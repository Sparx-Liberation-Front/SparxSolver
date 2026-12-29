import type { ProviderProtocol } from '../types';
import { openaiCompatibleProvider } from './openaiCompatible';
import { anthropicProvider } from './anthropic';
import { geminiProvider } from './gemini';
import type { ModelProvider } from './types';

export type { ModelProvider, ProviderChatInput } from './types';

export function createProvider(protocol: ProviderProtocol): ModelProvider {
  if (protocol === 'gemini') return geminiProvider;
  if (protocol === 'anthropic') return anthropicProvider;
  return openaiCompatibleProvider;
}
