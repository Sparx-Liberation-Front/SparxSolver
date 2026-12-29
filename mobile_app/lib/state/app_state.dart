import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:flutter_inappwebview/flutter_inappwebview.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../models/app_models.dart';

class HomeworkSite {
  const HomeworkSite(this.id, this.label, this.url);

  final String id;
  final String label;
  final String url;
}

const List<HomeworkSite> homeworkSites = [
  HomeworkSite('maths', 'Sparx Maths', 'https://maths.sparx-learning.com/student'),
  HomeworkSite('science', 'Sparx Science', 'https://science.sparx-learning.com'),
];

class SparxAppState extends ChangeNotifier {
  static const String defaultInitialUrl = 'https://maths.sparx-learning.com/student';

  SharedPreferences? _prefs;
  InAppWebViewController? webViewController;

  bool ready = false;
  bool engineReady = false;
  bool mcpReady = false;
  List<String> mcpTools = [];

  Map<String, ProviderProfile> profiles = {};
  String activeProviderId = 'openrouter';
  List<ModelInfo> availableModels = [];
  String modelsStatus = 'Loading models...';
  bool modelsLoading = false;
  int _modelsRequestSeq = 0;

  AgentSettings settings = AgentSettings();
  List<ChatEntry> chatEntries = [
    ChatMessageEntry(
      role: 'system',
      text: 'Ask the agent anything, or tell it to go autopilot. Tool calls appear here live.',
    ),
  ];
  final List<LogEntry> logs = [];
  List<BookworkEntry> bookworks = [];

  String mode = 'chat';
  bool automationRunning = false;
  bool chatBusy = false;
  String statusText = 'Idle';
  String statusLevel = 'info';

  String currentUrl = defaultInitialUrl;
  String currentSiteId = 'maths';

  @override
  void dispose() {
    webViewController = null;
    super.dispose();
  }

  // ---- Persistence ----

  Future<void> load() async {
    _prefs = await SharedPreferences.getInstance();
    final prefs = _prefs!;

    // Providers
    final rawProfiles = prefs.getString('sparxProviderProfiles');
    if (rawProfiles != null) {
      try {
        final decoded = jsonDecode(rawProfiles);
        if (decoded is Map) {
          decoded.forEach((key, value) {
            if (providerPresets.containsKey(key) && value is Map) {
              profiles[key.toString()] = ProviderProfile.fromJson(
                Map<String, dynamic>.from(value),
                key.toString(),
              );
            }
          });
        }
      } catch (_) {}
    }

    // Migrate the old single-provider config from earlier mobile builds.
    if (profiles.isEmpty) {
      try {
        final savedProvider = prefs.getString('provider_config');
        if (savedProvider != null) {
          final decoded = jsonDecode(savedProvider);
          if (decoded is Map) {
            final provider = (decoded['provider'] ?? 'openrouter').toString();
            if (providerPresets.containsKey(provider)) {
              final rawKeys = decoded['apiKeys'];
              final keys = rawKeys is List
                  ? rawKeys.map((e) => e.toString()).join('\n')
                  : (rawKeys ?? prefs.getString('api_keys') ?? '').toString();
              profiles[provider] = ProviderProfile.fromJson({
                'apiKeys': keys,
                'model': decoded['model']?.toString() ?? '',
                'baseUrl': decoded['baseUrl']?.toString() ?? '',
                'selectedModels': decoded['model'] == null ? <String>[] : [decoded['model'].toString()],
                'sendScreenshots': decoded['sendScreenshots'] != false,
              }, provider);
            }
          }
        } else if ((prefs.getString('api_keys') ?? '').isNotEmpty) {
          profiles['gemini'] = ProviderProfile.fromJson({
            'apiKeys': prefs.getString('api_keys') ?? '',
            'model': 'gemini-4-hydrogen',
            'baseUrl': providerPresets['gemini']!.baseUrl,
            'selectedModels': ['gemini-4-hydrogen'],
          }, 'gemini');
        }
      } catch (_) {}
    }

    final savedActive = prefs.getString('sparxActiveProvider');
    if (savedActive != null && providerPresets.containsKey(savedActive)) {
      activeProviderId = savedActive;
    } else if (!providerPresets.containsKey(activeProviderId)) {
      activeProviderId = 'openrouter';
    }
    ensureProfile(activeProviderId);

    // Settings
    final savedSettings = prefs.getString('ai_settings');
    if (savedSettings != null) {
      try {
        final decoded = jsonDecode(savedSettings);
        if (decoded is Map) {
          settings = AgentSettings.fromJson(Map<String, dynamic>.from(decoded), settings);
        }
      } catch (_) {}
    }

    // Bookwork
    final savedBookworks = prefs.getString('bookworks');
    if (savedBookworks != null) {
      try {
        final decoded = jsonDecode(savedBookworks);
        if (decoded is List) {
          bookworks = decoded
              .whereType<Map>()
              .map((entry) => BookworkEntry.fromJson(Map<String, dynamic>.from(entry)))
              .where((entry) => entry.code.trim().isNotEmpty)
              .toList();
        }
      } catch (_) {}
    }

    final savedUrl = prefs.getString('sparxCurrentUrl');
    if (savedUrl != null && savedUrl.trim().isNotEmpty) {
      currentUrl = savedUrl.trim();
      currentSiteId = 'custom';
      for (final site in homeworkSites) {
        if (site.url == currentUrl) {
          currentSiteId = site.id;
          break;
        }
      }
    }

    ready = true;
    notifyListeners();
  }

  Future<void> _persistProfiles() async {
    final prefs = _prefs;
    if (prefs == null) return;
    final encoded = <String, dynamic>{};
    profiles.forEach((id, profile) => encoded[id] = profile.toJson());
    await prefs.setString('sparxProviderProfiles', jsonEncode(encoded));
    await prefs.setString('sparxActiveProvider', activeProviderId);
  }

  Future<void> _persistSettings() async {
    final prefs = _prefs;
    if (prefs == null) return;
    await prefs.setString('ai_settings', jsonEncode(settings.toJson()));
  }

  Future<void> _persistBookworks() async {
    final prefs = _prefs;
    if (prefs == null) return;
    await prefs.setString('bookworks', jsonEncode(bookworks.map((entry) => entry.toJson()).toList()));
  }

  Future<void> _persistUrl() async {
    await _prefs?.setString('sparxCurrentUrl', currentUrl);
  }

  // ---- Providers ----

  ProviderProfile ensureProfile(String id) {
    final preset = providerPresets[id] ?? providerPresets['openrouter']!;
    return profiles.putIfAbsent(
      id,
      () => ProviderProfile(
        model: preset.defaultModel,
        baseUrl: preset.baseUrl,
        selectedModels: preset.defaultModel.isEmpty ? [] : [preset.defaultModel],
      ),
    );
  }

  ProviderProfile get activeProfile => ensureProfile(activeProviderId);
  ProviderPreset get activePreset => providerPresets[activeProviderId] ?? providerPresets['openrouter']!;

  List<String> get savedProviderIds => providerPresets.keys.where((id) {
        final profile = profiles[id];
        return profile != null && (profile.apiKeys.trim().isNotEmpty || profile.model.trim().isNotEmpty);
      }).toList();

  void switchProvider(String id) {
    if (!providerPresets.containsKey(id) || id == activeProviderId) return;
    activeProviderId = id;
    ensureProfile(id);
    _persistProfiles();
    availableModels = [];
    notifyListeners();
    refreshModels();
  }

  void updateActiveProfile(void Function(ProviderProfile profile) update, {bool refreshList = false}) {
    final profile = activeProfile;
    update(profile);
    if (refreshList) availableModels = [];
    _persistProfiles();
    notifyListeners();
  }

  void toggleModel(String id, bool checked) {
    final profile = activeProfile;
    if (checked) {
      if (!profile.selectedModels.contains(id)) profile.selectedModels.add(id);
    } else {
      profile.selectedModels.remove(id);
    }
    profile.model = profile.selectedModels.isNotEmpty ? profile.selectedModels.first : '';
    _persistProfiles();
    notifyListeners();
  }

  String? validateActiveProvider() {
    final config = providerConfigFromActive();
    final preset = activePreset;
    if ((config['model'] as String).isEmpty) return 'Please tick or enter a model name first.';
    if ((config['baseUrl'] as String).isEmpty) return 'Please enter the provider base URL first.';
    if (preset.requiresKey && (config['apiKeys'] as List).isEmpty) {
      return 'Please enter at least one API key for ${preset.label} first.';
    }
    return null;
  }

  Map<String, dynamic> providerConfigFromActive() {
    final profile = activeProfile;
    final model = profile.model.trim().isNotEmpty
        ? profile.model.trim()
        : (profile.selectedModels.isNotEmpty ? profile.selectedModels.first : '');
    return {
      'provider': activeProviderId,
      'model': model,
      'baseUrl': profile.baseUrl.trim(),
      'apiKeys': profile.keyList,
      'sendScreenshots': profile.sendScreenshots,
      'fallbackModels': profile.selectedModels.where((id) => id.isNotEmpty && id != model).toList(),
    };
  }

  Map<String, dynamic>? _profileToProviderConfig(String id) {
    final preset = providerPresets[id];
    final profile = profiles[id];
    if (preset == null || profile == null) return null;
    final keys = profile.keyList;
    if (preset.requiresKey && keys.isEmpty) return null;
    final baseUrl = (profile.baseUrl.trim().isNotEmpty ? profile.baseUrl : preset.baseUrl).trim();
    if (baseUrl.isEmpty) return null;
    final selected = profile.selectedModels.where((id) => id.isNotEmpty).toList();
    final model = (profile.model.trim().isNotEmpty
            ? profile.model.trim()
            : (selected.isNotEmpty ? selected.first : preset.defaultModel))
        .trim();
    if (model.isEmpty) return null;
    return {
      'provider': id,
      'model': model,
      'baseUrl': baseUrl,
      'apiKeys': keys,
      'sendScreenshots': profile.sendScreenshots,
      'fallbackModels': selected.where((entry) => entry != model).toList(),
    };
  }

  /// Rotation pool: active provider first, then all other valid saved providers.
  List<Map<String, dynamic>> allProviderConfigs() {
    final active = providerConfigFromActive();
    final list = [active];
    final seen = <String>{
      '${active['provider']}|${active['baseUrl']}|${active['model']}|${(active['apiKeys'] as List).join('\u0001')}',
    };
    for (final id in providerPresets.keys) {
      if (id == activeProviderId) continue;
      final config = _profileToProviderConfig(id);
      if (config == null) continue;
      final signature = '${config['provider']}|${config['baseUrl']}|${config['model']}|${(config['apiKeys'] as List).join('\u0001')}';
      if (seen.contains(signature)) continue;
      seen.add(signature);
      list.add(config);
    }
    return list;
  }

  Future<void> refreshModels() async {
    final seq = ++_modelsRequestSeq;
    final provider = activeProviderId;
    final preset = activePreset;
    final profile = activeProfile;
    final baseUrl = profile.baseUrl.trim().isNotEmpty ? profile.baseUrl.trim() : preset.baseUrl;
    final key = profile.firstKey;
    modelsLoading = true;
    modelsStatus = 'Loading models from the provider...';
    notifyListeners();
    await _eval(
      'SparxEngine.listModels(${jsonEncode(provider)}, ${jsonEncode(baseUrl)}, ${jsonEncode(key)}, $seq);',
    );
  }

  void _handleModelsResult(Map<String, dynamic> payload) {
    final requestId = payload['requestId'];
    if (requestId is num && requestId.toInt() != _modelsRequestSeq) return;
    if (payload['provider'] != null && payload['provider'].toString() != activeProviderId) return;
    final resultRaw = payload['result'];
    if (resultRaw is! Map) return;
    final result = Map<String, dynamic>.from(resultRaw);
    final rawModels = result['models'];
    availableModels = rawModels is List
        ? rawModels
            .whereType<Map>()
            .map((entry) => ModelInfo.fromJson(Map<String, dynamic>.from(entry)))
            .toList()
        : [];
    modelsLoading = false;
    if (result['source'] == 'api') {
      modelsStatus = 'Loaded ${availableModels.length} live models from the provider. Tick the ones you want to use.';
    } else if (result['error'] != null && result['error'].toString().isNotEmpty) {
      modelsStatus = 'Showing suggested models (live list unavailable: ${result['error']}).';
    } else {
      modelsStatus = 'Showing suggested models. Tick the ones you want to use.';
    }
    notifyListeners();
  }

  List<ModelInfo> modelsForDisplay(String query, String priceFilter) {
    final list = availableModels.toList();
    final known = availableModels.map((model) => model.id).toSet();
    for (final id in activeProfile.selectedModels) {
      if (known.contains(id)) continue;
      final isOpenRouterFree = id.toLowerCase() == 'openrouter/free';
      list.insert(
        0,
        ModelInfo(
          id: id,
          name: isOpenRouterFree ? 'OpenRouter Free' : id,
          provider: activeProviderId,
          power: 'medium',
          quota: 'medium',
          vision: false,
          tools: false,
          free: isOpenRouterFree || id.toLowerCase().endsWith(':free'),
          goodForSparx: isOpenRouterFree,
          tags: isOpenRouterFree ? const ['Free', 'Good for Sparx'] : const ['Custom'],
          note: isOpenRouterFree
              ? 'OpenRouter automatic free router: picks an available free model.'
              : 'Custom model id typed by hand.',
        ),
      );
    }
    final needle = query.trim().toLowerCase();
    return list.where((model) {
      if (priceFilter == 'free' && !model.free) return false;
      if (priceFilter == 'paid' && model.free) return false;
      if (needle.isEmpty) return true;
      final haystack = '${model.id} ${model.name} ${model.tags.join(' ')} ${model.note}'.toLowerCase();
      return haystack.contains(needle);
    }).toList();
  }

  // ---- Settings ----

  void setNumericSetting(String key, double value) {
    switch (key) {
      case 'minDelaySeconds':
        settings.minDelaySeconds = value.clamp(0, 120).toDouble();
        if (settings.maxDelaySeconds < settings.minDelaySeconds) {
          settings.maxDelaySeconds = settings.minDelaySeconds;
        }
        break;
      case 'maxDelaySeconds':
        settings.maxDelaySeconds = value.clamp(settings.minDelaySeconds, 300).toDouble();
        break;
      case 'requestTimeoutSeconds':
        settings.requestTimeoutSeconds = value.clamp(10, 300).toDouble();
        break;
      case 'retryDelaySeconds':
        settings.retryDelaySeconds = value.clamp(0, 60).toDouble();
        break;
      case 'maxRequestAttempts':
        settings.maxRequestAttempts = value.round().clamp(1, 10);
        break;
    }
    _persistSettings();
    notifyListeners();
  }

  void setDebugMode(bool value) {
    settings.debugMode = value;
    _persistSettings();
    notifyListeners();
  }

  Future<void> saveSettings() async {
    await _persistProfiles();
    await _persistSettings();
  }

  // ---- WebView / engine bridge ----

  void attachWebView(InAppWebViewController controller) {
    webViewController = controller;
    controller.addJavaScriptHandler(
      handlerName: 'SparxBridge',
      callback: (args) {
        if (args.isNotEmpty && args[0] is Map) {
          handleBridgeMessage(Map<String, dynamic>.from(args[0] as Map));
        }
        return null;
      },
    );
  }

  Future<void> injectEngine() async {
    final controller = webViewController;
    if (controller == null) return;
    try {
      final jsCode = await rootBundle.loadString('assets/sparx_engine_bridge.js');
      await controller.evaluateJavascript(source: jsCode);
      await controller.evaluateJavascript(
        source: 'SparxEngine.setBookworks(${jsonEncode(bookworks.map((entry) => entry.toJson()).toList())});',
      );
      addLog('Loaded Sparx Engine into page.', 'info');
    } catch (error) {
      addLog('Could not inject Sparx Engine: $error', 'error');
    }
  }

  /// Called when the WebView starts loading a new page (navigation destroys the injected engine).
  void handlePageLoadStart() {
    engineReady = false;
    if (automationRunning || chatBusy || mode == 'autopilot') {
      automationRunning = false;
      chatBusy = false;
      mode = 'chat';
      statusText = 'Idle';
      statusLevel = 'info';
      logs.add(LogEntry(text: 'Page changed. The agent was stopped.', level: 'warn'));
    }
    for (final entry in chatEntries) {
      if (entry is ToolCallEntry && entry.running) {
        entry.running = false;
        entry.ok = false;
        entry.details = {'resultText': 'Page changed before the tool finished.'};
        entry.isError = true;
      }
    }
    notifyListeners();
  }

  Future<void> _eval(String script) async {
    final controller = webViewController;
    if (controller == null) return;
    try {
      await controller.evaluateJavascript(source: script);
    } catch (error) {
      addLog('Bridge error: $error', 'error');
    }
  }

  void handleBridgeMessage(Map<String, dynamic> message) {
    final type = message['type']?.toString() ?? '';
    final payloadRaw = message['payload'];
    final payload = payloadRaw is Map ? Map<String, dynamic>.from(payloadRaw) : <String, dynamic>{};

    switch (type) {
      case 'boot':
        engineReady = true;
        final state = payload['state'];
        if (state is Map) _applyState(Map<String, dynamic>.from(state));
        notifyListeners();
        if (availableModels.isEmpty) refreshModels();
        break;
      case 'mcp_ready':
        mcpReady = true;
        final tools = payload['tools'];
        mcpTools = tools is List ? tools.map((tool) => tool.toString()).toList() : [];
        addLog('MCP server ready (${mcpTools.length} tools): ${mcpTools.join(', ')}', 'success');
        notifyListeners();
        break;
      case 'event':
        _handleEvent(payload);
        break;
      case 'chat_done':
        chatBusy = false;
        if (payload['mode'] != null) mode = payload['mode'].toString();
        if (payload['ok'] == false && (payload['error']?.toString().isNotEmpty ?? false)) {
          chatEntries.add(ChatMessageEntry(role: 'system', level: 'error', text: payload['error'].toString()));
        }
        notifyListeners();
        break;
      case 'state':
        _applyState(payload);
        notifyListeners();
        break;
      case 'status':
        statusText = payload['text']?.toString() ?? statusText;
        statusLevel = payload['level']?.toString() ?? statusLevel;
        notifyListeners();
        break;
      case 'models_result':
        _handleModelsResult(payload);
        break;
      case 'bookwork_sync':
        _syncBookworks(payload['bookworks']);
        break;
      case 'console':
        addLog('[JS] ${payload['text'] ?? ''}', payload['level']?.toString() ?? 'info');
        break;
      case 'log':
        addLog(payload['text']?.toString() ?? '', payload['level']?.toString() ?? 'info');
        break;
    }
  }

  void _applyState(Map<String, dynamic> payload) {
    if (payload['mode'] != null) mode = payload['mode'].toString();
    if (payload['running'] is bool) automationRunning = payload['running'] as bool;
    if (payload['chatBusy'] is bool) chatBusy = payload['chatBusy'] as bool;
    if (payload['status'] is Map) {
      final status = Map<String, dynamic>.from(payload['status'] as Map);
      statusText = status['text']?.toString() ?? statusText;
      statusLevel = status['level']?.toString() ?? statusLevel;
    }
  }

  void _handleEvent(Map<String, dynamic> event) {
    final type = event['type']?.toString() ?? '';
    switch (type) {
      case 'log':
        final text = event['text']?.toString() ?? '';
        final level = event['level']?.toString() ?? 'info';
        logs.add(LogEntry(text: text, level: level));
        if (logs.length > 1000) logs.removeAt(0);
        chatEntries.add(ChatMessageEntry(role: 'system', level: level, text: text));
        break;
      case 'status':
        statusText = event['text']?.toString() ?? statusText;
        statusLevel = event['level']?.toString() ?? statusLevel;
        break;
      case 'mode':
        mode = event['mode']?.toString() ?? 'chat';
        if (mode == 'chat') automationRunning = false;
        break;
      case 'chat_user':
        chatEntries.add(ChatMessageEntry(role: 'user', text: event['text']?.toString() ?? ''));
        break;
      case 'chat_assistant':
        chatEntries.add(ChatMessageEntry(role: 'assistant', text: event['text']?.toString() ?? ''));
        break;
      case 'chat_reset':
        chatEntries = [ChatMessageEntry(role: 'system', text: 'Chat cleared.')];
        break;
      case 'tool_start':
        chatEntries.add(ToolCallEntry(
          id: event['id']?.toString() ?? '',
          name: event['name']?.toString() ?? '',
          args: event['args'] is Map ? Map<String, dynamic>.from(event['args'] as Map) : <String, dynamic>{},
        ));
        break;
      case 'tool_end':
        final id = event['id']?.toString() ?? '';
        final index = chatEntries.indexWhere((entry) => entry is ToolCallEntry && entry.id == id);
        final details = event['details'] is Map ? Map<String, dynamic>.from(event['details'] as Map) : <String, dynamic>{};
        final ok = event['ok'] == true;
        final summary = event['summary']?.toString() ?? '';
        if (index >= 0) {
          final entry = chatEntries[index] as ToolCallEntry;
          entry.running = false;
          entry.ok = ok;
          entry.summary = summary;
          entry.details = details;
          entry.isError = !ok;
        } else {
          chatEntries.add(ToolCallEntry(
            id: id,
            name: event['name']?.toString() ?? '',
            args: <String, dynamic>{},
            running: false,
            ok: ok,
            summary: summary,
            details: details,
            isError: !ok,
          ));
        }
        break;
    }
    notifyListeners();
  }

  // ---- Chat / autopilot ----

  List<Map<String, dynamic>> _withProviders() {
    return allProviderConfigs();
  }

  Future<void> sendChat(String message) async {
    final text = message.trim();
    if (text.isEmpty || chatBusy) return;
    if (!engineReady) {
      chatEntries.add(ChatMessageEntry(
        role: 'system',
        level: 'error',
        text: 'The Sparx engine is not loaded yet. Open the Browser tab and wait for the page to finish loading.',
      ));
      notifyListeners();
      return;
    }
    final validation = validateActiveProvider();
    if (validation != null) {
      chatEntries.add(ChatMessageEntry(role: 'system', level: 'warn', text: validation));
      notifyListeners();
      return;
    }
    if (automationRunning) {
      chatEntries.add(ChatMessageEntry(
        role: 'system',
        level: 'warn',
        text: 'Autopilot is running. Stop it before sending a chat message.',
      ));
      notifyListeners();
      return;
    }
    await saveSettings();
    chatBusy = true;
    notifyListeners();
    final input = {
      'message': text,
      'provider': providerConfigFromActive(),
      'providers': _withProviders(),
    };
    await _eval('SparxEngine.sendChat(${jsonEncode(input)}, ${jsonEncode(settings.toJson())});');
  }

  Future<void> startAutopilot() async {
    if (automationRunning) return;
    if (!engineReady) {
      chatEntries.add(ChatMessageEntry(
        role: 'system',
        level: 'error',
        text: 'The Sparx engine is not loaded yet. Open the Browser tab and wait for the page to finish loading.',
      ));
      notifyListeners();
      return;
    }
    final validation = validateActiveProvider();
    if (validation != null) {
      chatEntries.add(ChatMessageEntry(role: 'system', level: 'warn', text: validation));
      notifyListeners();
      return;
    }
    await saveSettings();
    final input = {
      'provider': providerConfigFromActive(),
      'providers': _withProviders(),
    };
    mode = 'autopilot';
    automationRunning = true;
    notifyListeners();
    await _eval('SparxEngine.startAutopilot(${jsonEncode(input)}, ${jsonEncode(settings.toJson())});');
  }

  Future<void> stopAutopilot() async {
    await _eval('SparxEngine.stopAutopilot();');
    automationRunning = false;
    mode = 'chat';
    notifyListeners();
  }

  Future<void> resetChat() async {
    if (chatBusy) {
      chatEntries.add(ChatMessageEntry(role: 'system', level: 'warn', text: 'The agent is still replying.'));
      notifyListeners();
      return;
    }
    await _eval('SparxEngine.resetChat();');
    chatEntries = [ChatMessageEntry(role: 'system', text: 'Chat cleared.')];
    notifyListeners();
  }

  // ---- Logs ----

  void addLog(String text, [String level = 'info']) {
    if (text.trim().isEmpty) return;
    logs.add(LogEntry(text: text, level: level));
    if (logs.length > 1000) logs.removeAt(0);
    notifyListeners();
  }

  void clearLogs() {
    logs.clear();
    notifyListeners();
  }

  // ---- Bookwork ----

  void _syncBookworks(Object? raw) {
    if (raw is! List) return;
    final incoming = <String, BookworkEntry>{};
    for (final item in raw) {
      if (item is Map) {
        final entry = BookworkEntry.fromJson(Map<String, dynamic>.from(item));
        final code = entry.code.trim().toLowerCase();
        if (code.isNotEmpty) incoming[code] = entry;
      }
    }
    bookworks = incoming.values.toList();
    _persistBookworks();
    notifyListeners();
  }

  Future<void> deleteBookwork(String code) async {
    bookworks.removeWhere((entry) => entry.code.toLowerCase() == code.toLowerCase());
    await _persistBookworks();
    notifyListeners();
    await _eval('SparxEngine.deleteBookwork(${jsonEncode(code)});');
  }

  Future<void> clearBookworks() async {
    bookworks = [];
    await _persistBookworks();
    notifyListeners();
    await _eval('SparxEngine.clearBookworks();');
  }

  Future<void> updateBookworkInfo(String code, String info) async {
    for (final entry in bookworks) {
      if (entry.code.toLowerCase() == code.toLowerCase()) {
        entry.info = info;
        break;
      }
    }
    await _persistBookworks();
    notifyListeners();
    await _eval('SparxEngine.updateBookworkInfo(${jsonEncode(code)}, ${jsonEncode(info)});');
  }

  // ---- Sites / navigation ----

  Future<bool> openUrl(String rawUrl) async {
    var url = rawUrl.trim();
    if (url.isEmpty) return false;
    if (!RegExp(r'^https?://', caseSensitive: false).hasMatch(url)) {
      url = 'https://$url';
    }
    final uri = Uri.tryParse(url);
    if (uri == null || !(uri.scheme == 'http' || uri.scheme == 'https') || uri.host.isEmpty) {
      return false;
    }
    currentUrl = url;
    currentSiteId = 'custom';
    for (final site in homeworkSites) {
      if (site.url == url) {
        currentSiteId = site.id;
        break;
      }
    }
    _persistUrl();
    notifyListeners();
    final controller = webViewController;
    if (controller != null) {
      await controller.loadUrl(urlRequest: URLRequest(url: WebUri(url)));
    }
    return true;
  }

  String bookworkMarkdown() {
    return '${bookworks.map((entry) => [
          '## Bookwork ${entry.code}',
          entry.savedAt.isEmpty ? '' : '**Saved:** ${entry.savedAt}',
          '**Answer:** ${entry.answer}',
          '',
          '### Working',
          entry.working.isNotEmpty ? entry.working : 'Working not captured.',
          entry.info.isNotEmpty ? '\n### Notes\n${entry.info}' : '',
        ].join('\n')).join('\n\n')}\n';
  }

  String bookworkHtml() {
    String escape(String value) => value
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;')
        .replaceAll('"', '&quot;');
    final items = bookworks.map((entry) {
      final working = entry.working.isNotEmpty
          ? '<h3>Working</h3><pre>${escape(entry.working)}</pre>'
          : '';
      final info = entry.info.isNotEmpty ? '<h3>Notes</h3><p>${escape(entry.info)}</p>' : '';
      return '<section><h2>Bookwork ${escape(entry.code)}</h2>'
          '<p><strong>Answer:</strong> ${escape(entry.answer)}</p>'
          '<p><strong>Saved:</strong> ${escape(entry.savedAt)}</p>'
          '$working$info</section>';
    }).join('\n');
    return '<!DOCTYPE html>\n<html lang="en"><head><meta charset="utf-8">'
        '<title>SparxSolver Bookwork</title>'
        '<style>body{font-family:system-ui,sans-serif;max-width:760px;margin:32px auto;padding:0 16px;line-height:1.5}'
        'section{border:1px solid #d7dee8;border-radius:8px;padding:12px 16px;margin:16px 0}'
        'pre{white-space:pre-wrap;background:#f4f6fa;padding:10px;border-radius:6px}</style></head>'
        '<body><h1>SparxSolver Bookwork</h1>\n$items\n</body></html>';
  }
}
