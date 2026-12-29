import type { ChatMessage, ChatResponse, ToolCall } from '../types';
import { cleanJsonSchema } from './schema';
import { createApiError, parseJsonObject, type ModelProvider, type ProviderChatInput } from './types';

/**
 * Adapter for the OpenAI Chat Completions API format.
 * Covers OpenAI, OpenRouter, Groq, Mistral, DeepSeek, Ollama (/v1) and any
 * other OpenAI-compatible endpoint.
 */
export const openaiCompatibleProvider: ModelProvider = {
  async chat(input: ProviderChatInput): Promise<ChatResponse> {
    const url = `${input.baseUrl.replace(/\/+$/, '')}/chat/completions`;
    const body: Record<string, any> = {
      model: input.model,
      messages: toOpenAiMessages(input.system, input.messages),
      stream: false
    };
    if (input.tools.length > 0) {
      body.tools = input.tools.map(tool => ({
        type: 'function',
        function: {
          name: tool.name,
          description: tool.description || '',
          parameters: cleanJsonSchema(tool.inputSchema)
        }
      }));
      body.tool_choice = 'auto';
    }
    if (typeof input.temperature === 'number') body.temperature = input.temperature;
    if (typeof input.maxTokens === 'number') body.max_tokens = input.maxTokens;

    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (input.apiKey) headers.Authorization = `Bearer ${input.apiKey}`;

    const res = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: input.signal
    });
    if (!res.ok) throw await createApiError(res, 'OpenAI-compatible');

    const data: any = await res.json();
    const message = data?.choices?.[0]?.message;
    if (!message) {
      throw new Error(`Provider returned no message: ${JSON.stringify(data).slice(0, 300)}`);
    }

    let text = '';
    if (typeof message.content === 'string') {
      text = message.content;
    } else if (Array.isArray(message.content)) {
      text = message.content
        .map((part: any) => (typeof part === 'string' ? part : part?.text || ''))
        .join('');
    }

    const toolCalls: ToolCall[] = [];
    if (Array.isArray(message.tool_calls)) {
      message.tool_calls.forEach((call: any, index: number) => {
        const fn = call?.function;
        if (!fn || !fn.name) return;
        toolCalls.push({
          id: call.id || `call_${Date.now()}_${index}`,
          name: fn.name,
          arguments: parseJsonObject(fn.arguments)
        });
      });
    }

    return { text: text || '', toolCalls };
  }
};

function toOpenAiMessages(system: string, messages: ChatMessage[]): any[] {
  const out: any[] = [{ role: 'system', content: system }];
  for (const message of messages) {
    if (message.role === 'user') {
      out.push({ role: 'user', content: message.content });
    } else if (message.role === 'assistant') {
      const entry: any = { role: 'assistant', content: message.content || '' };
      if (message.toolCalls && message.toolCalls.length > 0) {
        entry.tool_calls = message.toolCalls.map(call => ({
          id: call.id,
          type: 'function',
          function: { name: call.name, arguments: JSON.stringify(call.arguments ?? {}) }
        }));
      }
      out.push(entry);
    } else if (message.role === 'tool') {
      out.push({
        role: 'tool',
        tool_call_id: message.toolCallId,
        content: message.content.text ?? ''
      });
      if (message.content.images && message.content.images.length > 0) {
        out.push({
          role: 'user',
          content: [
            { type: 'text', text: `Image(s) returned by tool "${message.name}":` },
            ...message.content.images.map(image => ({
              type: 'image_url',
              image_url: { url: `data:${image.mimeType};base64,${image.data}` }
            }))
          ]
        });
      }
    }
  }
  return out;
}
