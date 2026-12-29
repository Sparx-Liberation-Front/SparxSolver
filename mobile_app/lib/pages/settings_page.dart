import 'package:flutter/material.dart';

import '../models/app_models.dart';
import '../state/app_state.dart';
import '../theme.dart';
import '../utils/tool_format.dart';

class SettingsPage extends StatefulWidget {
  const SettingsPage({super.key, required this.state});

  final SparxAppState state;

  @override
  State<SettingsPage> createState() => _SettingsPageState();
}

class _SettingsPageState extends State<SettingsPage> {
  SparxAppState get state => widget.state;

  final TextEditingController _apiKeys = TextEditingController();
  final TextEditingController _model = TextEditingController();
  final TextEditingController _baseUrl = TextEditingController();
  final TextEditingController _modelSearch = TextEditingController();
  final Map<String, TextEditingController> _numeric = {
    'minDelaySeconds': TextEditingController(),
    'maxDelaySeconds': TextEditingController(),
    'requestTimeoutSeconds': TextEditingController(),
    'retryDelaySeconds': TextEditingController(),
    'maxRequestAttempts': TextEditingController(),
  };
  String _priceFilter = 'all';
  String _loadedProvider = '';
  bool _loaded = false;

  @override
  void initState() {
    super.initState();
    state.addListener(_onState);
    _loadProviderFields();
    _loadSettingsFields();
    _loaded = true;
  }

  @override
  void dispose() {
    state.removeListener(_onState);
    _apiKeys.dispose();
    _model.dispose();
    _baseUrl.dispose();
    _modelSearch.dispose();
    for (final controller in _numeric.values) {
      controller.dispose();
    }
    super.dispose();
  }

  void _loadProviderFields() {
    final profile = state.activeProfile;
    _apiKeys.text = profile.apiKeys;
    _model.text = profile.model;
    _baseUrl.text = profile.baseUrl;
    _loadedProvider = state.activeProviderId;
    _loaded = true;
  }

  void _loadSettingsFields() {
    _numeric['minDelaySeconds']!.text = state.settings.minDelaySeconds.round().toString();
    _numeric['maxDelaySeconds']!.text = state.settings.maxDelaySeconds.round().toString();
    _numeric['requestTimeoutSeconds']!.text = state.settings.requestTimeoutSeconds.round().toString();
    _numeric['retryDelaySeconds']!.text = state.settings.retryDelaySeconds.round().toString();
    _numeric['maxRequestAttempts']!.text = state.settings.maxRequestAttempts.toString();
  }

  void _onState() {
    if (!mounted) return;
    if (state.ready && !_loaded) {
      _loadProviderFields();
      _loadSettingsFields();
    } else if (state.ready && _loadedProvider != state.activeProviderId) {
      _loadProviderFields();
    }
    setState(() {});
  }

  Future<void> _saveSettings() async {
    await state.saveSettings();
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(
      const SnackBar(content: Text('Saved AI settings.'), duration: Duration(seconds: 2)),
    );
  }

  Widget _sectionCard({required String title, required List<Widget> children, Widget? trailing}) {
    return Card(
      margin: const EdgeInsets.only(bottom: 12),
      color: panelColor,
      child: Padding(
        padding: const EdgeInsets.all(12),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Expanded(
                  child: Text(title, style: const TextStyle(fontSize: 15, fontWeight: FontWeight.bold, color: inkColor)),
                ),
                ?trailing,
              ],
            ),
            const SizedBox(height: 8),
            ...children,
          ],
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    if (!_loaded) {
      _loadProviderFields();
      _loadSettingsFields();
      _loaded = true;
    }
    final preset = state.activePreset;
    final profile = state.activeProfile;
    final savedIds = state.savedProviderIds;
    final filteredModels = state.modelsForDisplay(_modelSearch.text, _priceFilter);

    return ListView(
      padding: const EdgeInsets.fromLTRB(10, 10, 10, 24),
      children: [
        _sectionCard(
          title: 'AI Settings',
          children: [
            DropdownButtonFormField<String>(
              key: ValueKey('provider-${state.activeProviderId}'),
              initialValue: state.activeProviderId,
              decoration: const InputDecoration(labelText: 'Provider'),
              dropdownColor: panelRaisedColor,
              items: providerPresets.values
                  .map((item) => DropdownMenuItem<String>(value: item.id, child: Text(item.label)))
                  .toList(),
              onChanged: (value) {
                if (value == null) return;
                state.switchProvider(value);
              },
            ),
            if (savedIds.isNotEmpty) ...[
              const SizedBox(height: 10),
              const Text('Saved providers (tap to switch):', style: TextStyle(fontSize: 11, color: mutedInkColor)),
              const SizedBox(height: 6),
              Wrap(
                spacing: 6,
                runSpacing: 6,
                children: savedIds
                    .map((id) => ChoiceChip(
                          label: Text(providerShortLabels[id] ?? providerPresets[id]!.label, style: const TextStyle(fontSize: 12)),
                          selected: id == state.activeProviderId,
                          onSelected: (_) => state.switchProvider(id),
                        ))
                    .toList(),
              ),
            ],
            const SizedBox(height: 12),
            TextField(
              controller: _apiKeys,
              minLines: 3,
              maxLines: 6,
              keyboardType: TextInputType.multiline,
              textInputAction: TextInputAction.newline,
              style: const TextStyle(fontSize: 12, fontFamily: 'monospace', color: inkColor),
              decoration: InputDecoration(
                labelText: 'API keys for this provider',
                hintText: preset.keyPlaceholder,
                helperText: 'One API key per line (press Enter for a new line).',
                helperMaxLines: 2,
                suffixIcon: const Icon(Icons.key, size: 18),
              ),
              onChanged: (value) {
                state.updateActiveProfile((profile) => profile.apiKeys = value);
              },
            ),
            const SizedBox(height: 10),
            TextField(
              controller: _baseUrl,
              style: const TextStyle(fontSize: 12, fontFamily: 'monospace', color: inkColor),
              decoration: InputDecoration(
                labelText: 'Base URL',
                hintText: preset.baseUrl,
              ),
              onChanged: (value) {
                state.updateActiveProfile((profile) => profile.baseUrl = value);
              },
            ),
            const SizedBox(height: 10),
            TextField(
              controller: _model,
              style: const TextStyle(fontSize: 12, fontFamily: 'monospace', color: inkColor),
              decoration: InputDecoration(
                labelText: 'Primary model (auto-filled)',
                hintText: preset.defaultModel,
              ),
              onChanged: (value) {
                state.updateActiveProfile((profile) => profile.model = value);
              },
            ),
            const SizedBox(height: 12),
            _buildModelsSection(filteredModels),
            const SizedBox(height: 8),
            CheckboxListTile(
              contentPadding: EdgeInsets.zero,
              dense: true,
              title: const Text('Send screenshots to the model', style: TextStyle(fontSize: 13)),
              value: profile.sendScreenshots,
              onChanged: (value) {
                state.updateActiveProfile((profile) => profile.sendScreenshots = value ?? true);
              },
            ),
          ],
        ),
        _sectionCard(
          title: 'Thinking & Retry Settings',
          children: [
            Row(
              children: [
                Expanded(child: _numericField('Minimum thinking delay (s)', 'minDelaySeconds', 0, 120)),
                const SizedBox(width: 8),
                Expanded(child: _numericField('Maximum thinking delay (s)', 'maxDelaySeconds', 30, 300)),
              ],
            ),
            const SizedBox(height: 8),
            Row(
              children: [
                Expanded(child: _numericField('Request timeout (s)', 'requestTimeoutSeconds', 10, 300)),
                const SizedBox(width: 8),
                Expanded(child: _numericField('Retry wait (s)', 'retryDelaySeconds', 0, 60)),
              ],
            ),
            const SizedBox(height: 8),
            _numericField('Full fallback rounds (all providers, keys, models)', 'maxRequestAttempts', 1, 10),
            CheckboxListTile(
              contentPadding: EdgeInsets.zero,
              dense: true,
              title: const Text('Debug mode (short waits, for testing)', style: TextStyle(fontSize: 13)),
              value: state.settings.debugMode,
              onChanged: (value) => state.setDebugMode(value ?? false),
            ),
            const SizedBox(height: 4),
            const Text(
              'The agent asks for 30+ second human waits by default (1-2 minutes is the sweet spot). '
              'Debug mode shortens the wait to a few seconds. One round tries every provider, key, and model once before the agent retries.',
              style: TextStyle(fontSize: 11, color: mutedInkColor, height: 1.35),
            ),
            const SizedBox(height: 10),
            SizedBox(
              width: double.infinity,
              child: FilledButton.icon(
                onPressed: _saveSettings,
                icon: const Icon(Icons.save_outlined, size: 18),
                label: const Text('Save AI Settings'),
              ),
            ),
          ],
        ),
        _sectionCard(
          title: 'How to use',
          children: const [
            _HelpBullet(bold: 'Chat mode:', text: ' ask the agent anything, or tell it what to do on the Sparx page. It can read the page, click, fill, use the calculator and graph tools, and run code.'),
            _HelpBullet(bold: 'Autopilot:', text: ' press Autopilot, or type "go autopilot" in chat. The agent keeps solving questions until you stop it. You can add preferences in chat, for example "go autopilot, be quick".'),
            _HelpBullet(bold: 'Live tool calls:', text: ' every click, fill, calculator use, graph, and sandbox run appears in the chat live. Tap a compact row to expand a table with the tool, clicked element, Data AI ID, selector, and result.'),
            _HelpBullet(bold: 'Waits:', text: ' the agent asks for 30+ second human thinking waits. Turn on Debug mode for short waits while testing.'),
            _HelpBullet(bold: 'Providers:', text: ' pick a provider and model, paste your API keys (one per line), and press Save. All saved providers, keys, and ticked models rotate as fallbacks automatically.'),
            _HelpBullet(bold: 'Bookwork:', text: ' answers save automatically. Open the Bookwork tab to view working, add notes, and copy MD or HTML exports.'),
            _HelpBullet(bold: 'Websites:', text: ' use the Browser tab toolbar to switch between Sparx Maths, Sparx Science, or any custom homework URL.'),
          ],
        ),
      ],
    );
  }

  Widget _buildModelsSection(List<ModelInfo> filteredModels) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Row(
          children: [
            const Expanded(
              child: Text('Models to use (tick to select)', style: TextStyle(fontSize: 12, fontWeight: FontWeight.w600, color: inkColor)),
            ),
            TextButton.icon(
              onPressed: () {
                state.saveSettings();
                state.refreshModels();
              },
              icon: const Icon(Icons.refresh, size: 16),
              label: const Text('Refresh', style: TextStyle(fontSize: 12)),
            ),
          ],
        ),
        Row(
          children: [
            Expanded(
              child: TextField(
                controller: _modelSearch,
                style: const TextStyle(fontSize: 12),
                decoration: const InputDecoration(hintText: 'Search models...'),
                onChanged: (_) => setState(() {}),
              ),
            ),
            const SizedBox(width: 8),
            DropdownButton<String>(
              value: _priceFilter,
              dropdownColor: panelRaisedColor,
              style: const TextStyle(fontSize: 12, color: inkColor),
              items: const [
                DropdownMenuItem(value: 'all', child: Text('All models')),
                DropdownMenuItem(value: 'free', child: Text('Free only')),
                DropdownMenuItem(value: 'paid', child: Text('Paid only')),
              ],
              onChanged: (value) => setState(() => _priceFilter = value ?? 'all'),
            ),
          ],
        ),
        const SizedBox(height: 6),
        Text(state.modelsStatus, style: const TextStyle(fontSize: 11, color: mutedInkColor)),
        const SizedBox(height: 6),
        Material(
          color: backgroundColor,
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(6),
            side: const BorderSide(color: panelRaisedColor),
          ),
          clipBehavior: Clip.antiAlias,
          child: SizedBox(
            height: 300,
            child: state.modelsLoading && filteredModels.isEmpty
              ? const Center(child: CircularProgressIndicator(strokeWidth: 2))
              : filteredModels.isEmpty
                  ? const Center(
                      child: Padding(
                        padding: EdgeInsets.all(12),
                        child: Text(
                          'No models match these filters. Press Refresh or change the filter.',
                          style: TextStyle(fontSize: 12, color: mutedInkColor),
                          textAlign: TextAlign.center,
                        ),
                      ),
                    )
                  : ListView.builder(
                      padding: const EdgeInsets.symmetric(vertical: 4),
                      itemCount: filteredModels.length,
                      itemBuilder: (context, index) {
                        final model = filteredModels[index];
                        final selected = state.activeProfile.selectedModels;
                        final checked = selected.contains(model.id);
                        final primary = selected.isNotEmpty && selected.first == model.id;
                        return CheckboxListTile(
                          key: ValueKey('${state.activeProviderId}:${model.id}'),
                          dense: true,
                          contentPadding: const EdgeInsets.symmetric(horizontal: 6),
                          controlAffinity: ListTileControlAffinity.leading,
                          activeColor: accentColor,
                          value: checked,
                          onChanged: (value) => state.toggleModel(model.id, value ?? false),
                          title: Row(
                            children: [
                              Flexible(
                                child: Text(
                                  model.name,
                                  overflow: TextOverflow.ellipsis,
                                  style: TextStyle(
                                    fontSize: 12,
                                    fontWeight: FontWeight.w600,
                                    color: checked ? inkColor : mutedInkColor,
                                  ),
                                ),
                              ),
                              if (primary) ...[
                                const SizedBox(width: 6),
                                Container(
                                  padding: const EdgeInsets.symmetric(horizontal: 5, vertical: 1),
                                  decoration: BoxDecoration(
                                    color: accentStrongColor,
                                    borderRadius: BorderRadius.circular(4),
                                  ),
                                  child: const Text('Primary', style: TextStyle(fontSize: 9, color: Colors.white)),
                                ),
                              ],
                            ],
                          ),
                          subtitle: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(model.id, style: const TextStyle(fontSize: 10, fontFamily: 'monospace', color: mutedInkColor)),
                              const SizedBox(height: 3),
                              Wrap(
                                spacing: 4,
                                runSpacing: 3,
                                children: model.tags
                                    .map((tag) => Container(
                                          padding: const EdgeInsets.symmetric(horizontal: 4, vertical: 1),
                                          decoration: BoxDecoration(
                                            color: badgeColor(tag).withValues(alpha: 0.16),
                                            border: Border.all(color: badgeColor(tag).withValues(alpha: 0.5)),
                                            borderRadius: BorderRadius.circular(4),
                                          ),
                                          child: Text(tag, style: TextStyle(fontSize: 9, color: badgeColor(tag))),
                                        ))
                                    .toList(),
                              ),
                              if (model.note.isNotEmpty) ...[
                                const SizedBox(height: 3),
                                Text(model.note, style: const TextStyle(fontSize: 10, color: mutedInkColor)),
                              ],
                            ],
                          ),
                        );
                      },
                    ),
          ),
        ),
        const SizedBox(height: 4),
        const Text(
          'The first ticked model is used first; the rest are fallbacks. The agent rotates through every key and ticked model pair so each gets a turn, and uses all saved providers as extra fallbacks. Tags show power, quota use, and if the model fits Sparx (needs Vision and Tools).',
          style: TextStyle(fontSize: 11, color: mutedInkColor, height: 1.35),
        ),
      ],
    );
  }

  Widget _numericField(String label, String key, double min, double max) {
    return TextField(
      controller: _numeric[key],
      keyboardType: TextInputType.number,
      style: const TextStyle(fontSize: 12),
      decoration: InputDecoration(labelText: label),
      onChanged: (value) {
        final parsed = double.tryParse(value.trim());
        if (parsed != null) state.setNumericSetting(key, parsed);
      },
    );
  }
}

class _HelpBullet extends StatelessWidget {
  const _HelpBullet({required this.bold, required this.text});

  final String bold;
  final String text;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 6),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const Padding(
            padding: EdgeInsets.only(top: 5, right: 6),
            child: Icon(Icons.circle, size: 4, color: accentColor),
          ),
          Expanded(
            child: Text.rich(
              TextSpan(
                children: [
                  TextSpan(text: bold, style: const TextStyle(fontWeight: FontWeight.w600, color: inkColor)),
                  TextSpan(text: text, style: const TextStyle(color: mutedInkColor)),
                ],
              ),
              style: const TextStyle(fontSize: 11.5, height: 1.4),
            ),
          ),
        ],
      ),
    );
  }
}
