import { createMcpHandler, McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import type { ToolRuntime } from '../agent/runtime';

export const MCP_SERVER_INFO = { name: 'sparx-solver', version: '1.0.0' };

/**
 * Builds the Sparx MCP server. The same server is hosted by the desktop app
 * (Streamable HTTP at /mcp) and inside the mobile WebView (in-process handler).
 */
export function createSparxMcpServer(runtime: ToolRuntime): McpServer {
  const server = new McpServer(MCP_SERVER_INFO);

  server.registerTool(
    'get_screenshot_and_html',
    {
      title: 'Get screenshot and HTML',
      description: 'Takes a screenshot (when available) and gets the interactive elements, text, and LaTeX of the current page. Call this ONCE at the start of each screen, then act on the returned interactiveElements. Do NOT call it twice in a row before acting.',
      inputSchema: z.object({
        selector: z.string().optional().describe('Optional CSS selector to scope the HTML scan.'),
        include_screenshot: z.boolean().optional().describe('Set false to skip the image and save tokens when you only need the interactiveElements list. Default true.')
      })
    },
    async (args) => ({ content: await runtime.executeTool('get_screenshot_and_html', args) })
  );

  server.registerTool(
    'playwright_click',
    {
      title: 'Click element',
      description: 'Click an element on the page using a CSS selector.',
      inputSchema: z.object({
        selector: z.string().describe('The CSS selector of the element to click.')
      })
    },
    async (args) => ({ content: await runtime.executeTool('playwright_click', args) })
  );

  server.registerTool(
    'playwright_fill',
    {
      title: 'Fill answer slot',
      description: 'Fill an answer slot with a value. The engine will automatically click the slot, then find and click the correct tile or keypad button, or type into a text box. Use this for ALL answer slots - numbers, fractions, operators like +, -, etc.',
      inputSchema: z.object({
        selector: z.string().describe('The CSS selector of the answer slot (e.g. [data-ai-id="15"]).'),
        value: z.string().describe('The value to enter, e.g. "5", "-22", "+", "-", "1/5".')
      })
    },
    async (args) => ({ content: await runtime.executeTool('playwright_fill', args) })
  );

  server.registerTool(
    'playwright_batch',
    {
      title: 'Batch page actions',
      description: 'Run several page actions in ONE tool call, in order: click, fill, or wait. Each action can set delay_ms (pause AFTER that action, in milliseconds); top-level delay_ms sets the default pause after each action (default 150). Use this to save tokens: fill all slots then submit, press several buttons in short succession (delay_ms: 60), or click, wait, click. Stops at the first failed action and returns each action result in order. There is no evaluate/script action.',
      inputSchema: z.object({
        actions: z.array(z.object({
          type: z.string().describe('Action type: "click", "fill", or "wait".'),
          selector: z.string().optional().describe('CSS selector for click or fill.'),
          value: z.string().optional().describe('Value for fill. For wait, an optional number of milliseconds.'),
          wait_ms: z.coerce.number().int().optional().describe('For wait actions: pause duration in milliseconds.'),
          delay_ms: z.coerce.number().int().optional().describe('Pause in milliseconds AFTER this action (for wait: pause duration). 0 to 10000 for actions, up to 60000 for wait.')
        })).min(1).max(40),
        delay_ms: z.coerce.number().int().optional().describe('Default pause in milliseconds after each action (default 150).')
      })
    },
    async (args) => ({ content: await runtime.executeTool('playwright_batch', args) })
  );

  server.registerTool(
    'set_mode',
    {
      title: 'Switch agent mode',
      description: 'Switch between "chat" and "autopilot". Call set_mode with mode "autopilot" when the user asks you to go autopilot or solve questions automatically; pass instructions to tell autopilot what the user wants. Call set_mode with mode "chat" to return to normal chat (or to stop autopilot when asked).',
      inputSchema: z.object({
        mode: z.enum(['chat', 'autopilot']).describe('Target mode.'),
        instructions: z.string().optional().describe('For autopilot: short summary of the user preferences and instructions to follow.')
      })
    },
    async (args) => ({ content: await runtime.executeTool('set_mode', args) })
  );

  server.registerTool(
    'calculator_evaluate',
    {
      title: 'Scientific calculator',
      description: 'Evaluate a maths expression precisely with a persistent scientific calculator. State persists between calls: ans holds the previous result, and assignments like x = 5 or f(t) = t^2 are kept. Supports arithmetic, fractions (exact fraction returned when possible), powers, roots, trig/log/exp, constants pi/e/i, complex numbers, matrices, statistics, units, and symbolic simplify()/derivative(). Use it for all non-trivial arithmetic instead of mental maths. Examples: "2/3 + 1/4", "ans * 3", "x = 5\nx^2 + 1", "sin(30)" with angle_mode "deg", "derivative(\"x^3 + 2x\", \"x\")".',
      inputSchema: z.object({
        expression: z.string().describe('The maths expression, assignment, or multiple expressions separated by new lines or semicolons. Use ans for the previous result.'),
        angle_mode: z.string().optional().describe('Angle unit for trig functions: "rad" (default) or "deg".'),
        exact: z.boolean().optional().describe('Set false to skip the exact fraction form. Default true.')
      })
    },
    async (args) => ({ content: await runtime.executeTool('calculator_evaluate', args) })
  );

  server.registerTool(
    'calculator_graph',
    {
      title: 'Graphing calculator',
      description: 'Sample a function y = f(x) over a range and return a table of points, x-intercepts (roots), y-intercept, minimum/maximum, turning points, and an ASCII plot. Use this to answer graph questions precisely instead of estimating from the screenshot. Example: expression "x^2 - 2x - 3" with x_min -5 and x_max 5.',
      inputSchema: z.object({
        expression: z.string().describe('Function of x, e.g. "x^2 - 2x - 3" or "sin(x)". A leading "y =" or "f(x) =" is allowed.'),
        x_min: z.coerce.number().optional().describe('Left end of the x range (default -10).'),
        x_max: z.coerce.number().optional().describe('Right end of the x range (default 10).'),
        samples: z.coerce.number().int().optional().describe('Number of table points, 5 to 501 (default 81).'),
        width: z.coerce.number().int().optional().describe('ASCII plot width in characters, 21 to 121 (default 61).'),
        height: z.coerce.number().int().optional().describe('ASCII plot height in lines, 11 to 41 (default 21).'),
        angle_mode: z.string().optional().describe('Angle unit for trig functions: "rad" (default) or "deg".'),
        variable: z.string().optional().describe('Independent variable name (default "x").')
      })
    },
    async (args) => ({ content: await runtime.executeTool('calculator_graph', args) })
  );

  server.registerTool(
    'code_sandbox',
    {
      title: 'Code sandbox (JavaScript)',
      description: 'Run a short JavaScript program in an isolated sandbox with no network or page access, a memory limit, and a timeout. Use it to try algorithms, verify calculations, simulate steps, or brute-force answers. console.log output is captured. The completion value of the last expression (or the value of code such as "ans * 2") is returned. Variables from the calculator (including ans) are available by name. If the result is a number, it becomes the new ans for later calculator calls.',
      inputSchema: z.object({
        code: z.string().describe('JavaScript code to run. The value of the last expression is returned as result. Use console.log(...) for output. Max 20000 characters.'),
        language: z.string().optional().describe('Sandbox language. Currently "javascript" (default).'),
        timeout_ms: z.coerce.number().int().optional().describe('Timeout in milliseconds, 50 to 10000 (default 2000).')
      })
    },
    async (args) => ({ content: await runtime.executeTool('code_sandbox', args) })
  );

  server.registerTool(
    'calculate_answer',
    {
      title: 'Calculate answer',
      description: 'Write out your step-by-step mathematical working, determine the final answer, and estimate a realistic time range in seconds (min and max) that an average human student would take to solve this specific question BEFORE you fill any slots. ALWAYS request at least 30 seconds; 60-120 seconds (1-2 minutes) is the sweet spot. The server waits that long before answering (debug mode makes the wait much shorter).',
      inputSchema: z.object({
        step_by_step_working: z.string().describe('Concise, correct working out with one step per line. Wrap every mathematical expression in $...$ for KaTeX. Include a final line beginning with "Check:" that substitutes the answer back into the original question.'),
        final_answer: z.string().describe('The final calculated answer.'),
        min_human_delay_seconds: z.coerce.number().int().optional().describe('Minimum estimated seconds an average human student would take to solve this question. Must be at least 30; typical value 60.'),
        max_human_delay_seconds: z.coerce.number().int().optional().describe('Maximum estimated seconds an average human student would take to solve this question. Must be at least min and at least 30; typical sweet spot 60-120.')
      })
    },
    async (args) => ({ content: await runtime.executeTool('calculate_answer', args) })
  );

  server.registerTool(
    'get_bookwork_answer',
    {
      title: 'Get bookwork answer',
      description: 'Look up a previously saved answer for a given bookwork code. Call this FIRST on bookwork check screens before looking at tiles.',
      inputSchema: z.object({
        bookwork_code: z.string().describe('The bookwork code shown on the page, e.g. "4B" or "12".')
      })
    },
    async (args) => ({ content: await runtime.executeTool('get_bookwork_answer', args) })
  );

  server.registerTool(
    'task_done',
    {
      title: 'Task done',
      description: 'Call this when you have successfully solved the current screen.',
      inputSchema: z.object({
        message: z.string().optional().describe('A final summary of what was done.'),
        memory_for_next_part: z.string().optional().describe('Important facts or answers to remember for the next part.'),
        bookwork_code: z.string().optional().describe('The bookwork code (e.g. "34") shown on the page.'),
        answer: z.string().optional().describe('The final answer you entered for this question.')
      })
    },
    async (args) => ({ content: await runtime.executeTool('task_done', args) })
  );

  return server;
}

/** Streamable HTTP handler hosting the Sparx MCP server. */
export function createSparxMcpHandler(runtime: ToolRuntime) {
  return createMcpHandler(() => createSparxMcpServer(runtime));
}
