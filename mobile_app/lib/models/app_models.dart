class ProviderPreset {
  const ProviderPreset({
    required this.id,
    required this.label,
    required this.defaultModel,
    required this.baseUrl,
    required this.requiresKey,
    required this.keyPlaceholder,
    this.fallbackModels = const [],
  });

  final String id;
  final String label;
  final String defaultModel;
  final String baseUrl;
  final bool requiresKey;
  final String keyPlaceholder;
  final List<String> fallbackModels;
}

// Keep these presets in sync with src/engine/settings.ts
const Map<String, ProviderPreset> providerPresets = {
  'gemini': ProviderPreset(
    id: 'gemini',
    label: 'Google Gemini',
    defaultModel: 'gemini-4-hydrogen',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    requiresKey: true,
    keyPlaceholder: 'AIza... (one key per line)',
    fallbackModels: [
      'gemini-4-neon',
      'gemini-4-carbon',
      'gemini-4-hydrogen',
      'gemini-3.8-flash',
      'gemini-3.7-flash',
      'gemini-3.6-flash',
      'gemini-3.5-flash',
      'gemini-3.5-flash-lite',
      'gemini-3.1-flash-lite',
      'gemini-2.5-flash',
      'gemini-2.5-pro',
    ],
  ),
  'openai': ProviderPreset(
    id: 'openai',
    label: 'OpenAI',
    defaultModel: 'gpt-6.2-sol',
    baseUrl: 'https://api.openai.com/v1',
    requiresKey: true,
    keyPlaceholder: 'sk-... (one key per line)',
  ),
  'anthropic': ProviderPreset(
    id: 'anthropic',
    label: 'Anthropic Claude',
    defaultModel: 'claude-sonnet-5-6',
    baseUrl: 'https://api.anthropic.com/v1',
    requiresKey: true,
    keyPlaceholder: 'sk-ant-... (one key per line)',
  ),
  'openrouter': ProviderPreset(
    id: 'openrouter',
    label: 'OpenRouter',
    defaultModel: 'openrouter/free',
    baseUrl: 'https://openrouter.ai/api/v1',
    requiresKey: true,
    keyPlaceholder: 'sk-or-... (one key per line)',
  ),
  'groq': ProviderPreset(
    id: 'groq',
    label: 'Groq',
    defaultModel: 'llama-3.3-70b-versatile',
    baseUrl: 'https://api.groq.com/openai/v1',
    requiresKey: true,
    keyPlaceholder: 'gsk_... (one key per line)',
  ),
  'mistral': ProviderPreset(
    id: 'mistral',
    label: 'Mistral AI',
    defaultModel: 'mistral-large-latest',
    baseUrl: 'https://api.mistral.ai/v1',
    requiresKey: true,
    keyPlaceholder: 'API key (one per line)',
  ),
  'deepseek': ProviderPreset(
    id: 'deepseek',
    label: 'DeepSeek',
    defaultModel: 'deepseek-flash',
    baseUrl: 'https://api.deepseek.com',
    requiresKey: true,
    keyPlaceholder: 'sk-... (one key per line)',
  ),
  'ollama': ProviderPreset(
    id: 'ollama',
    label: 'Ollama (local)',
    defaultModel: 'qwen3',
    baseUrl: 'http://localhost:11434/v1',
    requiresKey: false,
    keyPlaceholder: 'Not needed for Ollama',
  ),
  'custom': ProviderPreset(
    id: 'custom',
    label: 'Custom (OpenAI-compatible)',
    defaultModel: '',
    baseUrl: '',
    requiresKey: false,
    keyPlaceholder: 'API key (if required)',
  ),
};

const Map<String, String> providerShortLabels = {
  'gemini': 'Gemini',
  'openai': 'OpenAI',
  'anthropic': 'Claude',
  'openrouter': 'OpenRouter',
  'groq': 'Groq',
  'mistral': 'Mistral',
  'deepseek': 'DeepSeek',
  'ollama': 'Ollama',
  'custom': 'Custom',
};

class ProviderProfile {
  ProviderProfile({
    this.apiKeys = '',
    this.model = '',
    this.baseUrl = '',
    List<String>? selectedModels,
    this.sendScreenshots = true,
  }) : selectedModels = selectedModels ?? <String>[];

  String apiKeys;
  String model;
  String baseUrl;
  List<String> selectedModels;
  bool sendScreenshots;

  List<String> get keyList => apiKeys
      .split(RegExp(r'[\r\n,]+'))
      .map((key) => key.trim())
      .where((key) => key.isNotEmpty)
      .toList();

  String get firstKey => keyList.isEmpty ? '' : keyList.first;

  Map<String, dynamic> toJson() => {
        'apiKeys': apiKeys,
        'model': model,
        'baseUrl': baseUrl,
        'selectedModels': selectedModels,
        'sendScreenshots': sendScreenshots,
      };

  factory ProviderProfile.fromJson(Map<String, dynamic> json, String providerId) {
    final preset = providerPresets[providerId];
    final selected = <String>[];
    if (json['selectedModels'] is List) {
      for (final item in json['selectedModels'] as List) {
        final id = item.toString().trim();
        if (id.isNotEmpty && !selected.contains(id)) selected.add(id);
      }
    }
    final model = (json['model'] ?? '').toString();
    if (selected.isEmpty && model.isNotEmpty) selected.add(model);
    if (selected.isEmpty && preset != null && preset.defaultModel.isNotEmpty) {
      selected.add(preset.defaultModel);
    }
    return ProviderProfile(
      apiKeys: (json['apiKeys'] ?? '').toString(),
      model: model.isEmpty ? (selected.isNotEmpty ? selected.first : '') : model,
      baseUrl: (json['baseUrl'] ?? '').toString(),
      selectedModels: selected,
      sendScreenshots: json['sendScreenshots'] != false,
    );
  }
}

class ModelInfo {
  ModelInfo({
    required this.id,
    required this.name,
    required this.provider,
    required this.power,
    required this.quota,
    required this.vision,
    required this.tools,
    required this.free,
    required this.goodForSparx,
    required this.tags,
    required this.note,
    this.contextLength,
  });

  final String id;
  final String name;
  final String provider;
  final String power;
  final String quota;
  final bool vision;
  final bool tools;
  final bool free;
  final bool goodForSparx;
  final List<String> tags;
  final String note;
  final int? contextLength;

  factory ModelInfo.fromJson(Map<String, dynamic> json) => ModelInfo(
        id: (json['id'] ?? '').toString(),
        name: (json['name'] ?? json['id'] ?? '').toString(),
        provider: (json['provider'] ?? '').toString(),
        power: (json['power'] ?? 'medium').toString(),
        quota: (json['quota'] ?? 'medium').toString(),
        vision: json['vision'] == true,
        tools: json['tools'] == true,
        free: json['free'] == true,
        goodForSparx: json['goodForSparx'] == true,
        tags: (json['tags'] is List)
            ? (json['tags'] as List).map((tag) => tag.toString()).toList()
            : <String>[],
        note: (json['note'] ?? '').toString(),
        contextLength: json['contextLength'] is num ? (json['contextLength'] as num).toInt() : null,
      );
}

class AgentSettings {
  AgentSettings({
    this.minDelaySeconds = 30,
    this.maxDelaySeconds = 180,
    this.requestTimeoutSeconds = 60,
    this.retryDelaySeconds = 2,
    this.maxRequestAttempts = 3,
    this.debugMode = false,
  });

  double minDelaySeconds;
  double maxDelaySeconds;
  double requestTimeoutSeconds;
  double retryDelaySeconds;
  int maxRequestAttempts;
  bool debugMode;

  Map<String, dynamic> toJson() => {
        'minDelaySeconds': minDelaySeconds.round(),
        'maxDelaySeconds': maxDelaySeconds.round(),
        'requestTimeoutSeconds': requestTimeoutSeconds.round(),
        'retryDelaySeconds': retryDelaySeconds.round(),
        'maxRequestAttempts': maxRequestAttempts,
        'debugMode': debugMode,
      };

  factory AgentSettings.fromJson(Map<String, dynamic> json, [AgentSettings? fallback]) {
    final base = fallback ?? AgentSettings();
    double numValue(String key, double current, double min, double max) {
      final raw = json[key];
      if (raw is num) return raw.toDouble().clamp(min, max).toDouble();
      return current;
    }

    final minDelay = numValue('minDelaySeconds', base.minDelaySeconds, 0, 120);
    final maxDelay = numValue('maxDelaySeconds', base.maxDelaySeconds, minDelay, 300);
    return AgentSettings(
      minDelaySeconds: minDelay,
      maxDelaySeconds: maxDelay,
      requestTimeoutSeconds: numValue('requestTimeoutSeconds', base.requestTimeoutSeconds, 10, 300),
      retryDelaySeconds: numValue('retryDelaySeconds', base.retryDelaySeconds, 0, 60),
      maxRequestAttempts: numValue('maxRequestAttempts', base.maxRequestAttempts.toDouble(), 1, 10).round(),
      debugMode: json['debugMode'] is bool ? json['debugMode'] as bool : base.debugMode,
    );
  }
}

class BookworkEntry {
  BookworkEntry({
    required this.code,
    this.answer = '',
    this.working = '',
    this.info = '',
    this.savedAt = '',
  });

  final String code;
  final String answer;
  final String working;
  String info;
  final String savedAt;

  factory BookworkEntry.fromJson(Map<String, dynamic> json) {
    String text(String key) => json[key]?.toString() ?? '';
    if (json['answer'] == null && json['code'] == null) {
      return BookworkEntry(code: '', answer: json.toString());
    }
    return BookworkEntry(
      code: text('code'),
      answer: text('answer'),
      working: text('working'),
      info: text('info'),
      savedAt: text('savedAt'),
    );
  }

  Map<String, dynamic> toJson() => {
        'code': code,
        'answer': answer,
        'working': working,
        'info': info,
        'savedAt': savedAt,
      };
}

sealed class ChatEntry {
  ChatEntry();
}

class ChatMessageEntry extends ChatEntry {
  ChatMessageEntry({
    required this.role,
    required this.text,
    this.level = 'info',
  });

  /// system, user or assistant.
  final String role;
  final String text;
  final String level;
}

class ToolCallEntry extends ChatEntry {
  ToolCallEntry({
    required this.id,
    required this.name,
    required this.args,
    this.running = true,
    this.ok,
    this.summary = '',
    this.details = const {},
    this.isError = false,
  });

  final String id;
  final String name;
  final Map<String, dynamic> args;
  bool running;
  bool? ok;
  String summary;
  Map<String, dynamic> details;
  bool isError;
}

class LogEntry {
  LogEntry({required this.text, this.level = 'info'});

  final String text;
  final String level;
}
