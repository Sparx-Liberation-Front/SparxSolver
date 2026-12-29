import type { ChatMessage, ChatResponse, ToolCall } from '../types';
import { cleanJsonSchema } from './schema';
import { createApiError, type ModelProvider, type ProviderChatInput } from './types';

/** Adapter for the Anthropic Messages API. */
export const anthropicProvider: ModelProvider = {
  async chat(input: ProviderChatInput): Promise<ChatResponse> {
    const url = `${input.baseUrl.replace(/\/+$/, '')}/messages`;
    const body: Record<string, any> = {
      model: input.model,
      max_tokens: input.maxTokens || 8192,
      system: input.system,
      messages: toAnthropicMessages(input.messages)
    };
    if (input.tools.length > 0) {
      body.tools = input.tools.map(tool => ({
        name: tool.name,
        description: tool.description || '',
        input_schema: cleanJsonSchema(tool.inputSchema)
      }));
    }
    if (typeof input.temperature === 'number') body.temperature = input.temperature;

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'anthropic-version': '2023-06-01'
    };
    if (input.apiKey) headers['x-api-key'] = input.apiKey;

    const res = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: input.signal
    });
    if (!res.ok) throw await createApiError(res, 'Anthropic');

    const data: any = await res.json();
    const blocks: any[] = Array.isArray(data?.content) ? data.content : [];
    let text = '';
    const toolCalls: ToolCall[] = [];
    for (const block of blocks) {
      if (block?.type === 'text' && typeof block.text === 'string') {
        text += block.text;
      } else if (block?.type === 'tool_use') {
        toolCalls.push({
          id: block.id || `toolu_${Date.now()}`,
          name: block.name,
          arguments: block.input && typeof block.input === 'object' ? block.input : {}
        });
      }
    }
    return { text, toolCalls };
  }
};

function toAnthropicMessages(messages: ChatMessage[]): any[] {
  const out: any[] = [];
  for (const message of messages) {
    if (message.role === 'user') {
      out.push({ role: 'user', content: message.content });
    } else if (message.role === 'assistant') {
      const blocks: any[] = [];
      if (message.content) blocks.push({ type: 'text', text: message.content });
      for (const call of message.toolCalls || []) {
        blocks.push({ type: 'tool_use', id: call.id, name: call.name, input: call.arguments ?? {} });
      }
      out.push({ role: 'assistant', content: blocks.length > 0 ? blocks : '' });
    } else if (message.role === 'tool') {
      const content: any[] = [];
      if (message.content.text) content.push({ type: 'text', text: message.content.text });
      for (const image of message.content.images || []) {
        content.push({
          type: 'image',
          source: { type: 'base64', media_type: image.mimeType, data: image.data }
        });
      }
      const toolResult: any = {
        type: 'tool_result',
        tool_use_id: message.toolCallId,
        content: content.length > 0 ? content : ''
      };
      const last = out[out.length - 1];
      if (last && last.role === 'user' && Array.isArray(last.content) && last.content.every((block: any) => block.type === 'tool_result')) {
        last.content.push(toolResult);
      } else {
        out.push({ role: 'user', content: [toolResult] });
      }
    }
  }
  return out;
}
