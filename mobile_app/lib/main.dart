import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_inappwebview/flutter_inappwebview.dart';
import 'package:flutter_math_fork/flutter_math.dart';
import 'package:shared_preferences/shared_preferences.dart';

const _ink = Color(0xFFE8EEF5);
const _mutedInk = Color(0xFFAAB7C5);
const _background = Color(0xFF10161D);
const _panel = Color(0xFF1B242D);
const _panelRaised = Color(0xFF26333E);
const _accent = Color(0xFF2F9E9A);
const _accentStrong = Color(0xFF237A78);

class _ProviderPreset {
  const _ProviderPreset({
    required this.label,
    required this.defaultModel,
    required this.baseUrl,
    required this.requiresKey,
    required this.keyPlaceholder,
  });

  final String label;
  final String defaultModel;
  final String baseUrl;
  final bool requiresKey;
  final String keyPlaceholder;
}

// Keep these presets in sync with src/engine/settings.ts
const Map<String, _ProviderPreset> _providerPresets = {
  'gemini': _ProviderPreset(label: 'Google Gemini', defaultModel: 'gemini-4-hydrogen', baseUrl: 'https://generativelanguage.googleapis.com/v1beta', requiresKey: true, keyPlaceholder: 'AIza... (one key per line)'),
  'openai': _ProviderPreset(label: 'OpenAI', defaultModel: 'gpt-6.2-sol', baseUrl: 'https://api.openai.com/v1', requiresKey: true, keyPlaceholder: 'sk-... (one key per line)'),
  'anthropic': _ProviderPreset(label: 'Anthropic Claude', defaultModel: 'claude-sonnet-5-6', baseUrl: 'https://api.anthropic.com/v1', requiresKey: true, keyPlaceholder: 'sk-ant-... (one key per line)'),
  'openrouter': _ProviderPreset(label: 'OpenRouter', defaultModel: 'openrouter/free', baseUrl: 'https://openrouter.ai/api/v1', requiresKey: true, keyPlaceholder: 'sk-or-... (one key per line)'),
  'groq': _ProviderPreset(label: 'Groq', defaultModel: 'llama-3.3-70b-versatile', baseUrl: 'https://api.groq.com/openai/v1', requiresKey: true, keyPlaceholder: 'gsk_... (one key per line)'),
  'mistral': _ProviderPreset(label: 'Mistral AI', defaultModel: 'mistral-large-latest', baseUrl: 'https://api.mistral.ai/v1', requiresKey: true, keyPlaceholder: 'API key (one per line)'),
  'deepseek': _ProviderPreset(label: 'DeepSeek', defaultModel: 'deepseek-flash', baseUrl: 'https://api.deepseek.com', requiresKey: true, keyPlaceholder: 'sk-... (one key per line)'),
  'ollama': _ProviderPreset(label: 'Ollama (local)', defaultModel: 'qwen3', baseUrl: 'http://localhost:11434/v1', requiresKey: false, keyPlaceholder: 'Not needed for Ollama'),
  'custom': _ProviderPreset(label: 'Custom (OpenAI-compatible)', defaultModel: '', baseUrl: '', requiresKey: false, keyPlaceholder: 'API key (if required)'),
};

class MathMarkup extends StatelessWidget {
  const MathMarkup(this.value, {super.key, this.fontSize = 14, this.color = _ink});

  final String value;
  final double fontSize;
  final Color color;

  @override
  Widget build(BuildContext context) {
    final parts = RegExp(r'(\$\$.*?\$\$|\$.*?\$|\\\(.*?\\\)|\\\[.*?\\\])', dotAll: true)
        .allMatches(value)
        .toList();
    if (parts.isEmpty) return Text(value, style: TextStyle(color: color, fontSize: fontSize, height: 1.35));

    final children = <Widget>[];
    var cursor = 0;
    for (final match in parts) {
      if (match.start > cursor) {
        children.add(Text(value.substring(cursor, match.start), style: TextStyle(color: color, fontSize: fontSize, height: 1.35)));
      }
      var expression = match.group(0)!;
      final display = expression.startsWith(r'$$') || expression.startsWith(r'\[');
      if (expression.startsWith(r'$$')) expression = expression.substring(2, expression.length - 2);
      if (expression.startsWith(r'$')) expression = expression.substring(1, expression.length - 1);
      if (expression.startsWith(r'\(')) expression = expression.substring(2, expression.length - 2);
      if (expression.startsWith(r'\[')) expression = expression.substring(2, expression.length - 2);
      children.add(Padding(
        padding: EdgeInsets.symmetric(vertical: display ? 4 : 0),
        child: Math.tex(
          expression,
          mathStyle: display ? MathStyle.display : MathStyle.text,
          textStyle: TextStyle(color: color, fontSize: fontSize),
          onErrorFallback: (error) => Text(expression, style: TextStyle(color: color, fontSize: fontSize)),
        ),
      ));
      cursor = match.end;
    }
    if (cursor < value.length) {
      children.add(Text(value.substring(cursor), style: TextStyle(color: color, fontSize: fontSize, height: 1.35)));
    }
    return Wrap(crossAxisAlignment: WrapCrossAlignment.center, children: children);
  }
}

void main() {
  WidgetsFlutterBinding.ensureInitialized();
  runApp(const SparxSolverApp());
}

class SparxSolverApp extends StatelessWidget {
  const SparxSolverApp({super.key});

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'SparxSolver',
      debugShowCheckedModeBanner: false,
      theme: ThemeData.dark().copyWith(
        scaffoldBackgroundColor: _background,
        colorScheme: const ColorScheme.dark(
          primary: _accent,
          secondary: Color(0xFF72C7C1),
          surface: _panel,
          onPrimary: Colors.white,
          onSurface: _ink,
        ),
        appBarTheme: const AppBarTheme(backgroundColor: _panel, foregroundColor: _ink),
        drawerTheme: const DrawerThemeData(backgroundColor: _panel),
        elevatedButtonTheme: ElevatedButtonThemeData(
          style: ElevatedButton.styleFrom(backgroundColor: _accentStrong, foregroundColor: Colors.white),
        ),
      ),
      home: const SparxBrowserScreen(),
    );
  }
}

class SparxBrowserScreen extends StatefulWidget {
  const SparxBrowserScreen({super.key});

  @override
  State<SparxBrowserScreen> createState() => _SparxBrowserScreenState();
}

class _SparxBrowserScreenState extends State<SparxBrowserScreen> {
  InAppWebViewController? _webViewController;
  final TextEditingController _apiKeyController = TextEditingController();
  final TextEditingController _modelController = TextEditingController();
  final TextEditingController _baseUrlController = TextEditingController();
  final List<String> _logs = [];
  final List<Map<String, dynamic>> _bookworks = [];
  bool _isAutomationRunning = false;
  String _statusText = 'Idle';
  String _statusLevel = 'info';
  bool _showApiKeys = false;
  bool _debugMode = false;
  String _provider = 'openrouter';
  final Map<String, double> _settings = {
    'minDelaySeconds': 30,
    'maxDelaySeconds': 180,
    'requestTimeoutSeconds': 60,
    'retryDelaySeconds': 2,
    'maxRequestAttempts': 3,
  };

  @override
  void initState() {
    super.initState();
    _loadSavedConfig();
  }

  Future<void> _loadSavedConfig() async {
    final prefs = await SharedPreferences.getInstance();
    String provider = 'openrouter';
    String model = '';
    String baseUrl = '';
    String keys = prefs.getString('api_keys') ?? '';

    final savedProvider = prefs.getString('provider_config');
    if (savedProvider != null) {
      final decoded = jsonDecode(savedProvider) as Map<String, dynamic>;
      provider = decoded['provider']?.toString() ?? 'openrouter';
      model = decoded['model']?.toString() ?? '';
      baseUrl = decoded['baseUrl']?.toString() ?? '';
      final savedKeys = decoded['apiKeys'];
      if (savedKeys is List) keys = savedKeys.map((e) => e.toString()).join('\n');
      if (savedKeys is String) keys = savedKeys;
    } else if (keys.isNotEmpty) {
      // Legacy builds stored Gemini-only keys without a provider.
      provider = 'gemini';
    }
    if (!_providerPresets.containsKey(provider)) provider = 'openrouter';
    final preset = _providerPresets[provider]!;

    final savedSettings = prefs.getString('ai_settings');
    final savedBookworks = prefs.getString('bookworks');
    if (savedSettings != null) {
      final decoded = jsonDecode(savedSettings) as Map<String, dynamic>;
      decoded.forEach((key, value) {
        if (key == 'debugMode') {
          _debugMode = value == true;
        } else if (_settings.containsKey(key) && value is num) {
          _settings[key] = value.toDouble();
        }
      });
    }
    if (savedBookworks != null) {
      final decoded = jsonDecode(savedBookworks) as List<dynamic>;
      _bookworks.addAll(decoded.map((item) => Map<String, dynamic>.from(item as Map)));
    }
    setState(() {
      _provider = provider;
      _apiKeyController.text = keys;
      _modelController.text = model.isNotEmpty ? model : preset.defaultModel;
      _baseUrlController.text = baseUrl.isNotEmpty ? baseUrl : preset.baseUrl;
    });
  }

  Future<void> _saveProviderConfig(String model, String baseUrl, String keys) async {
    final prefs = await SharedPreferences.getInstance();
    final keysList = keys.split('\n').map((e) => e.trim()).where((e) => e.isNotEmpty).toList();
    await prefs.setString('api_keys', keys);
    await prefs.setString('provider_config', jsonEncode({
      'provider': _provider,
      'model': model,
      'baseUrl': baseUrl,
      'apiKeys': keysList,
    }));
  }

  Future<void> _saveMobileState() async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString('ai_settings', jsonEncode(_settingsPayload()));
    await prefs.setString('bookworks', jsonEncode(_bookworks));
  }

  Map<String, dynamic> _settingsPayload() {
    final Map<String, dynamic> payload = _settings.map((key, value) => MapEntry(key, value.round()));
    payload['debugMode'] = _debugMode;
    return payload;
  }

  void _addLog(String text, String level) {
    final time = DateTime.now().toString().split(' ')[1].substring(0, 8);
    setState(() {
      _logs.insert(0, '[$time] $text');
    });
  }

  void _toggleAutomation() async {
    final model = _modelController.text.trim();
    final baseUrl = _baseUrlController.text.trim();
    final rawKeys = _apiKeyController.text.trim();
    final keysList = rawKeys.split('\n').map((e) => e.trim()).where((e) => e.isNotEmpty).toList();
    final preset = _providerPresets[_provider]!;

    if (!_isAutomationRunning) {
      if (model.isEmpty) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('Please enter a model name!')),
        );
        return;
      }
      if (baseUrl.isEmpty) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('Please enter the provider base URL!')),
        );
        return;
      }
      if (preset.requiresKey && keysList.isEmpty) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('Please enter at least one API key for ${preset.label}!')),
        );
        return;
      }
    }

    await _saveProviderConfig(model, baseUrl, rawKeys);

    if (_isAutomationRunning) {
      await _webViewController?.evaluateJavascript(source: "SparxEngine.stopAutomation();");
      setState(() => _isAutomationRunning = false);
    } else {
      final providerConfig = jsonEncode({
        'provider': _provider,
        'model': model,
        'baseUrl': baseUrl,
        'apiKeys': keysList,
        'sendScreenshots': false,
      });
      final jsonSettings = jsonEncode(_settingsPayload());
      await _webViewController?.evaluateJavascript(source: "SparxEngine.startAutomation($providerConfig, $jsonSettings);");
      setState(() => _isAutomationRunning = true);
    }
  }

  void _setSetting(String key, String value) {
    final parsed = double.tryParse(value);
    if (parsed == null) return;
    setState(() {
      _settings[key] = parsed.clamp(key == 'maxRequestAttempts' ? 1 : 0, key == 'requestTimeoutSeconds' ? 300 : key == 'maxRequestAttempts' ? 10 : 300).toDouble();
      if (key == 'minDelaySeconds' && _settings['maxDelaySeconds']! < parsed) _settings['maxDelaySeconds'] = parsed;
      if (key == 'maxDelaySeconds' && parsed < _settings['minDelaySeconds']!) _settings['minDelaySeconds'] = parsed;
    });
    _saveMobileState();
  }

  void _handleBookworkSync(dynamic payload) {
    final entriesByCode = <String, Map<String, dynamic>>{};
    for (final item in (payload['bookworks'] as List<dynamic>? ?? [])) {
      final entry = Map<String, dynamic>.from(item as Map);
      final code = '${entry['code'] ?? ''}'.trim();
      if (code.isNotEmpty) entriesByCode[code.toLowerCase()] = entry;
    }
    setState(() {
      _bookworks
        ..clear()
        ..addAll(entriesByCode.values);
    });
    _saveMobileState();
  }

  Future<void> _deleteBookwork(String code) async {
    await _webViewController?.evaluateJavascript(source: 'SparxEngine.deleteBookwork(${jsonEncode(code)});');
  }

  Future<void> _clearBookworks() async {
    await _webViewController?.evaluateJavascript(source: 'SparxEngine.clearBookworks();');
  }

  Future<void> _saveBookworkInfo(String code, String info) async {
    await _webViewController?.evaluateJavascript(source: 'SparxEngine.updateBookworkInfo(${jsonEncode(code)}, ${jsonEncode(info)});');
  }

  String _bookworkMarkdown() => '${_bookworks.map((entry) => [
        '## Bookwork ${entry['code']}',
        entry['savedAt'] == null ? '' : '**Saved:** ${entry['savedAt']}',
        '**Answer:** ${entry['answer']}',
        '',
        '### Working',
        (entry['working'] as String?)?.isNotEmpty == true ? entry['working'] : 'Working not captured.',
        (entry['info'] as String?)?.isNotEmpty == true ? '\n### Notes\n${entry['info']}' : ''
      ].join('\n')).join('\n\n')}\n';

  Future<void> _showBookworkExport() async {
    final export = _bookworkMarkdown();
    await showDialog<void>(
      context: context,
      builder: (context) => AlertDialog(
        title: const Text('Bookwork Markdown'),
        content: SizedBox(width: 560, child: SingleChildScrollView(child: SelectableText(export))),
        actions: [
          TextButton(onPressed: () { Clipboard.setData(ClipboardData(text: export)); Navigator.pop(context); }, child: const Text('Copy')),
          TextButton(onPressed: () => Navigator.pop(context), child: const Text('Close')),
        ],
      ),
    );
  }

  Widget _settingField(String label, String key) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 10),
      child: TextFormField(
        initialValue: _settings[key]!.round().toString(),
        keyboardType: TextInputType.number,
        decoration: InputDecoration(labelText: label, border: const OutlineInputBorder()),
        onChanged: (value) => _setSetting(key, value),
      ),
    );
  }

  @override
  void dispose() {
    _apiKeyController.dispose();
    _modelController.dispose();
    _baseUrlController.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        backgroundColor: _panel,
        title: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Text('SparxSolver', style: TextStyle(fontWeight: FontWeight.bold)),
            Text(_statusText, style: TextStyle(fontSize: 11, color: _statusLevel == 'warn' ? const Color(0xFFF0B35B) : _mutedInk)),
          ],
        ),
        actions: [
          IconButton(
            icon: Icon(_isAutomationRunning ? Icons.stop_circle : Icons.play_circle, 
                 color: _isAutomationRunning ? Colors.redAccent : const Color(0xFF4ADE80)),
            onPressed: _toggleAutomation,
          ),
          Builder(
            builder: (context) => IconButton(
              icon: Stack(
                children: [
                  const Icon(Icons.terminal),
                  if (_logs.isNotEmpty)
                    Positioned(
                      right: 0,
                      top: 0,
                      child: Container(
                        padding: const EdgeInsets.all(2),
                        decoration: const BoxDecoration(color: _accent, shape: BoxShape.circle),
                        constraints: const BoxConstraints(minWidth: 10, minHeight: 10),
                      ),
                    )
                ],
              ),
              onPressed: () => Scaffold.of(context).openDrawer(),
              tooltip: 'Live Logs',
            ),
          ),
          Builder(
            builder: (context) => IconButton(
              icon: const Icon(Icons.settings),
              onPressed: () => Scaffold.of(context).openEndDrawer(),
              tooltip: 'Settings & Keys',
            ),
          ),
        ],
      ),
      drawer: Drawer(
        backgroundColor: _background,
        child: SafeArea(
          child: Column(
            children: [
              Container(
                padding: const EdgeInsets.all(16),
                color: _panel,
                child: Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    Row(
                      children: [
                        const Icon(Icons.terminal, color: _accent),
                        const SizedBox(width: 8),
                        const Text('Live Logs', style: TextStyle(fontSize: 16, fontWeight: FontWeight.bold, color: Colors.white)),
                        const SizedBox(width: 6),
                        Text('(${_logs.length})', style: const TextStyle(fontSize: 12, color: Colors.grey)),
                      ],
                    ),
                    Row(
                      children: [
                        IconButton(
                          icon: const Icon(Icons.delete_outline, color: Colors.grey),
                          onPressed: () => setState(() => _logs.clear()),
                          tooltip: 'Clear Logs',
                        ),
                        IconButton(
                          icon: const Icon(Icons.close, color: Colors.white70),
                          onPressed: () => Navigator.of(context).pop(),
                        ),
                      ],
                    )
                  ],
                ),
              ),
              Expanded(
                child: Container(
                  padding: const EdgeInsets.all(8.0),
                  child: ListView.builder(
                    itemCount: _logs.length,
                    itemBuilder: (context, index) {
                      final logText = _logs[index];
                      Color logColor = Colors.white70;
                      if (logText.contains('[JS ERR]') || logText.contains('Error')) {
                        logColor = Colors.redAccent;
                      } else if (logText.contains('[JS WARN]')) {
                        logColor = const Color(0xFFF0B35B);
                      } else if (logText.contains('🤖 AI Tool:')) {
                        logColor = const Color(0xFF72B7D8);
                      } else if (logText.contains('✓ Question Finished')) {
                        logColor = const Color(0xFF72C7C1);
                      }

                      return Padding(
                        padding: const EdgeInsets.symmetric(vertical: 2.0),
                        child: SelectableText(
                          logText,
                          style: TextStyle(fontFamily: 'monospace', fontSize: 11, color: logColor),
                        ),
                      );
                    },
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
      endDrawer: Drawer(
        backgroundColor: _panel,
        child: Padding(
          padding: const EdgeInsets.all(16.0),
          child: ListView(
            children: [
              const Text('AI Settings', style: TextStyle(fontSize: 18, fontWeight: FontWeight.bold, color: Colors.white)),
              const SizedBox(height: 6),
              const Text('Pick a provider and model. Ollama and custom OpenAI-compatible endpoints work too.', style: TextStyle(fontSize: 12, color: Colors.grey)),
              const SizedBox(height: 12),
              InputDecorator(
                decoration: const InputDecoration(
                  border: OutlineInputBorder(),
                  labelText: 'Provider',
                  contentPadding: EdgeInsets.symmetric(horizontal: 12, vertical: 4),
                ),
                child: DropdownButtonHideUnderline(
                  child: DropdownButton<String>(
                    value: _provider,
                    isDense: true,
                    isExpanded: true,
                    dropdownColor: _panelRaised,
                    style: const TextStyle(fontSize: 13, color: _ink),
                    items: _providerPresets.entries
                        .map((entry) => DropdownMenuItem<String>(value: entry.key, child: Text(entry.value.label)))
                        .toList(),
                    onChanged: (value) {
                      if (value == null) return;
                      setState(() {
                        _provider = value;
                        final preset = _providerPresets[value]!;
                        _modelController.text = preset.defaultModel;
                        _baseUrlController.text = preset.baseUrl;
                      });
                    },
                  ),
                ),
              ),
              const SizedBox(height: 10),
              TextField(
                controller: _modelController,
                style: const TextStyle(fontSize: 12, fontFamily: 'monospace', color: _ink),
                decoration: InputDecoration(
                  border: const OutlineInputBorder(),
                  labelText: 'Model',
                  hintText: _providerPresets[_provider]!.defaultModel,
                  fillColor: _background,
                  filled: true,
                ),
              ),
              const SizedBox(height: 10),
              TextField(
                controller: _baseUrlController,
                style: const TextStyle(fontSize: 12, fontFamily: 'monospace', color: _ink),
                decoration: InputDecoration(
                  border: const OutlineInputBorder(),
                  labelText: 'Base URL',
                  hintText: _providerPresets[_provider]!.baseUrl,
                  fillColor: _background,
                  filled: true,
                ),
              ),
              const SizedBox(height: 10),
              TextField(
                controller: _apiKeyController,
                maxLines: _showApiKeys ? 4 : 1,
                obscureText: !_showApiKeys,
                style: const TextStyle(fontSize: 12, fontFamily: 'monospace', color: _ink),
                decoration: InputDecoration(
                  border: const OutlineInputBorder(),
                  labelText: 'API keys',
                  hintText: _providerPresets[_provider]!.keyPlaceholder,
                  fillColor: _background,
                  filled: true,
                  suffixIcon: const Icon(Icons.key),
                ),
              ),
              CheckboxListTile(
                contentPadding: EdgeInsets.zero,
                title: const Text('Show API keys', style: TextStyle(fontSize: 12)),
                value: _showApiKeys,
                onChanged: (value) => setState(() => _showApiKeys = value ?? false),
              ),
              const Divider(),
              _settingField('Minimum thinking delay (seconds)', 'minDelaySeconds'),
              _settingField('Maximum thinking delay (seconds)', 'maxDelaySeconds'),
              _settingField('Request timeout (seconds)', 'requestTimeoutSeconds'),
              _settingField('Wait between retries (seconds)', 'retryDelaySeconds'),
              _settingField('Full fallback rounds (all providers, keys, models)', 'maxRequestAttempts'),
              CheckboxListTile(
                contentPadding: EdgeInsets.zero,
                title: const Text('Debug mode (short waits)', style: TextStyle(fontSize: 12)),
                value: _debugMode,
                onChanged: (value) {
                  setState(() => _debugMode = value ?? false);
                  _saveMobileState();
                },
              ),
              const SizedBox(height: 20),
              ElevatedButton.icon(
                onPressed: _toggleAutomation,
                style: ElevatedButton.styleFrom(
                  backgroundColor: _isAutomationRunning ? const Color(0xFFB94A52) : _accentStrong,
                  foregroundColor: Colors.white,
                  padding: const EdgeInsets.symmetric(vertical: 12),
                ),
                icon: Icon(_isAutomationRunning ? Icons.stop : Icons.play_arrow),
                label: Text(_isAutomationRunning ? 'Stop Automation' : 'Start Automation'),
              ),
              const SizedBox(height: 24),
              Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  const Text('Bookwork', style: TextStyle(fontSize: 16, fontWeight: FontWeight.bold)),
                  Row(children: [
                    IconButton(onPressed: _showBookworkExport, icon: const Icon(Icons.copy, size: 19), tooltip: 'Copy Markdown'),
                    IconButton(onPressed: _clearBookworks, icon: const Icon(Icons.delete_sweep, size: 19), tooltip: 'Clear all'),
                  ]),
                ],
              ),
              const Divider(),
              if (_bookworks.isEmpty) const Text('No saved bookworks yet.', style: TextStyle(fontSize: 12, color: Colors.grey)),
              ..._bookworks.map((b) => Card(
                color: _panelRaised,
                child: ExpansionTile(
                  title: Text('Code ${b['code']}', style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 13)),
                  subtitle: MathMarkup('Answer: ${b['answer']}', fontSize: 12, color: const Color(0xFF72C7C1)),
                  trailing: IconButton(
                    icon: const Icon(Icons.delete_outline, color: Colors.redAccent),
                    onPressed: () => _deleteBookwork('${b['code']}'),
                  ),
                  children: [
                    if ((b['working'] as String? ?? '').isNotEmpty)
                      Padding(padding: const EdgeInsets.all(12), child: MathMarkup(b['working'] as String)),
                    Padding(
                      padding: const EdgeInsets.fromLTRB(12, 0, 12, 12),
                      child: TextFormField(
                        initialValue: b['info'] as String? ?? '',
                        maxLines: 3,
                        decoration: const InputDecoration(labelText: 'Notes', border: OutlineInputBorder()),
                        onChanged: (value) => b['info'] = value,
                        onFieldSubmitted: (value) => _saveBookworkInfo('${b['code']}', value),
                      ),
                    ),
                    Align(
                      alignment: Alignment.centerRight,
                      child: TextButton(onPressed: () => _saveBookworkInfo('${b['code']}', b['info'] as String? ?? ''), child: const Text('Save notes')),
                    ),
                  ],
                ),
              )),
            ],
          ),
        ),
      ),
      body: InAppWebView(
        initialUrlRequest: URLRequest(url: WebUri("https://sparxmaths.uk")),
        onWebViewCreated: (controller) {
          _webViewController = controller;

          // Set up JavaScript bridge handler
          controller.addJavaScriptHandler(
            handlerName: 'SparxBridge',
            callback: (args) {
              final data = args[0];
              final String type = data['type'] ?? '';
              final payload = data['payload'] ?? {};

              if (type == 'log') {
                _addLog(payload['text'] ?? '', payload['level'] ?? 'info');
              } else if (type == 'bookwork_add') {
                _handleBookworkSync({'bookworks': [..._bookworks, payload]});
              } else if (type == 'bookwork_sync') {
                _handleBookworkSync(payload);
              } else if (type == 'status') {
                setState(() {
                  _statusText = payload['text'] ?? 'Idle';
                  _statusLevel = payload['level'] ?? 'info';
                });
              }
            },
          );
        },
        onLoadStop: (controller, url) async {
          // Inject embedded Sparx Engine JS script into page context
          final jsCode = await rootBundle.loadString('assets/sparx_engine_bridge.js');
          await controller.evaluateJavascript(source: jsCode);
          await controller.evaluateJavascript(source: 'SparxEngine.setBookworks(${jsonEncode(_bookworks)});');
          _addLog('Loaded Sparx Engine into page.', 'info');
        },
      ),
    );
  }
}
