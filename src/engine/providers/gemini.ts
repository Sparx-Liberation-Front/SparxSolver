import type { ChatMessage, ChatResponse, ToolCall } from '../types';
import { toGeminiSchema } from './schema';
import { createApiError, type ModelProvider, type ProviderChatInput } from './types';

// Gemini 3/4 require the thought signature from each model response to be
// echoed back with the matching functionCall part. If history has no signature
// (for example an older Gemini 2.5 response), this dummy value skips validation
// as documented at https://aistudio.google.com/docs/thought-signatures.
const DUMMY_THOUGHT_SIGNATURE = 'skip_thought_signature_validator';
const SYNTHETIC_ID_PREFIX = 'gemini_call_';

/** Adapter for the Gemini generateContent REST API. */
export const geminiProvider: ModelProvider = {
  async chat(input: ProviderChatInput): Promise<ChatResponse> {
    const model = input.model.replace(/^models\//, '');
    const url = `${input.baseUrl.replace(/\/+$/, '')}/models/${encodeURIComponent(model)}:generateContent`;
    const body: Record<string, any> = {
      systemInstruction: { parts: [{ text: input.system }] },
      contents: toGeminiContents(input.messages)
    };
    if (input.tools.length > 0) {
      body.tools = [{
        functionDeclarations: input.tools.map(tool => ({
          name: tool.name,
          description: tool.description || '',
          parameters: toGeminiSchema(tool.inputSchema)
        }))
      }];
    }
    const generationConfig: Record<string, any> = {};
    if (typeof input.temperature === 'number') generationConfig.temperature = input.temperature;
    if (typeof input.maxTokens === 'number') generationConfig.maxOutputTokens = input.maxTokens;
    if (Object.keys(generationConfig).length > 0) body.generationConfig = generationConfig;

    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (input.apiKey) headers['x-goog-api-key'] = input.apiKey;

    const res = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: input.signal
    });
    if (!res.ok) throw await createApiError(res, 'Gemini');

    const data: any = await res.json();
    const candidate = data?.candidates?.[0];
    if (!candidate) {
      const reason = data?.promptFeedback?.blockReason || data?.error?.message;
      throw new Error(`Gemini returned no candidates${reason ? `: ${reason}` : `: ${JSON.stringify(data).slice(0, 300)}`}`);
    }

    const parts: any[] = Array.isArray(candidate?.content?.parts) ? candidate.content.parts : [];
    let text = '';
    let textSignature: string | undefined;
    const toolCalls: ToolCall[] = [];
    let callIndex = 0;

    for (const part of parts) {
      const signature = readSignature(part);
      if (part?.functionCall && part.functionCall.name) {
        toolCalls.push({
          id: part.functionCall.id || `${SYNTHETIC_ID_PREFIX}${Date.now()}_${callIndex++}`,
          name: part.functionCall.name,
          arguments: part.functionCall.args && typeof part.functionCall.args === 'object' ? part.functionCall.args : {},
          thoughtSignature: signature
        });
      } else if (typeof part?.text === 'string' && !part.thought) {
        text += part.text;
        if (signature) textSignature = signature;
      } else if (signature && toolCalls.length === 0) {
        // Thought summary part or empty text part carrying the signature.
        textSignature = signature;
      }
    }
    // Function calls carry their own signatures. Only keep a text-level
    // signature when the response had no function call.
    if (toolCalls.length > 0) {
      if (textSignature && !toolCalls[0].thoughtSignature) toolCalls[0].thoughtSignature = textSignature;
      return { text, toolCalls };
    }
    return { text, toolCalls, thoughtSignature: textSignature };
  }
};

function readSignature(part: any): string | undefined {
  if (!part) return undefined;
  if (typeof part.thoughtSignature === 'string' && part.thoughtSignature) return part.thoughtSignature;
  if (typeof part.thought_signature === 'string' && part.thought_signature) return part.thought_signature;
  return undefined;
}

function realCallId(id: string | undefined): string | undefined {
  if (!id) return undefined;
  return id.startsWith(SYNTHETIC_ID_PREFIX) ? undefined : id;
}

function toGeminiContents(messages: ChatMessage[]): any[] {
  const out: any[] = [];
  for (const message of messages) {
    if (message.role === 'user') {
      out.push({ role: 'user', parts: [{ text: message.content }] });
    } else if (message.role === 'assistant') {
      const parts: any[] = [];
      if (message.content || message.thoughtSignature) {
        const textPart: any = { text: message.content || '' };
        if (message.thoughtSignature) textPart.thoughtSignature = message.thoughtSignature;
        parts.push(textPart);
      }

      const calls = message.toolCalls || [];
      const hasSignature = calls.some(call => !!call.thoughtSignature);
      calls.forEach((call, index) => {
        const functionCall: any = { name: call.name, args: call.arguments ?? {} };
        const callId = realCallId(call.id);
        if (callId) functionCall.id = callId;

        const part: any = { functionCall };
        if (call.thoughtSignature) {
          part.thoughtSignature = call.thoughtSignature;
        } else if (index === 0 && !hasSignature && !message.thoughtSignature) {
          part.thoughtSignature = DUMMY_THOUGHT_SIGNATURE;
        }
        parts.push(part);
      });

      out.push({ role: 'model', parts: parts.length > 0 ? parts : [{ text: '' }] });
    } else if (message.role === 'tool') {
      const functionResponse: any = {
        name: message.name,
        response: asResponseObject(message.content.text)
      };
      const callId = realCallId(message.toolCallId);
      if (callId) functionResponse.id = callId;

      const parts: any[] = [{ functionResponse }];
      for (const image of message.content.images || []) {
        parts.push({ inlineData: { mimeType: image.mimeType, data: image.data } });
      }
      const last = out[out.length - 1];
      if (last && last.role === 'user' && Array.isArray(last.parts) && last.parts.every((part: any) => part.functionResponse || part.inlineData)) {
        last.parts.push(...parts);
      } else {
        out.push({ role: 'user', parts });
      }
    }
  }
  return out;
}

function asResponseObject(text: string | undefined): Record<string, any> {
  if (!text) return { result: '' };
  try {
    const parsed = JSON.parse(text);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
    return { result: parsed };
  } catch (e) {
    return { result: text };
  }
}
