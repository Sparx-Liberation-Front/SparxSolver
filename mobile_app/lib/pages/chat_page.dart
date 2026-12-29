import 'package:flutter/material.dart';

import '../models/app_models.dart';
import '../state/app_state.dart';
import '../theme.dart';
import '../widgets/math_markup.dart';
import '../widgets/tool_card.dart';

class ChatPage extends StatefulWidget {
  const ChatPage({super.key, required this.state});

  final SparxAppState state;

  @override
  State<ChatPage> createState() => _ChatPageState();
}

class _ChatPageState extends State<ChatPage> {
  final TextEditingController _input = TextEditingController();
  final ScrollController _scroll = ScrollController();
  late int _lastEntryCount;

  SparxAppState get state => widget.state;

  @override
  void initState() {
    super.initState();
    _lastEntryCount = state.chatEntries.length;
    state.addListener(_onState);
  }

  @override
  void dispose() {
    state.removeListener(_onState);
    _input.dispose();
    _scroll.dispose();
    super.dispose();
  }

  void _onState() {
    if (!mounted) return;
    if (state.chatEntries.length != _lastEntryCount) {
      _lastEntryCount = state.chatEntries.length;
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (_scroll.hasClients) {
          _scroll.animateTo(
            _scroll.position.maxScrollExtent,
            duration: const Duration(milliseconds: 180),
            curve: Curves.easeOut,
          );
        }
      });
    }
    setState(() {});
  }

  Future<void> _send() async {
    final text = _input.text.trim();
    if (text.isEmpty || state.chatBusy) return;
    _input.clear();
    await state.sendChat(text);
  }

  Color _statusColor() {
    switch (state.statusLevel) {
      case 'error':
        return const Color(0xFFF87171);
      case 'warn':
        return const Color(0xFFF0B35B);
      case 'success':
        return const Color(0xFF4ADE80);
      case 'action':
        return const Color(0xFF72C7C1);
      default:
        return mutedInkColor;
    }
  }

  Widget _buildEntry(BuildContext context, ChatEntry entry) {
    if (entry is ToolCallEntry) {
      return ToolCard(entry: entry);
    }
    if (entry is ChatMessageEntry) {
      final isUser = entry.role == 'user';
      final isAssistant = entry.role == 'assistant';
      Color color = inkColor;
      Color background = panelColor;
      if (isUser) {
        background = accentStrongColor.withValues(alpha: 0.65);
      } else if (!isAssistant) {
        if (entry.level == 'error') {
          color = const Color(0xFFFCA5A5);
          background = const Color(0xFF3A1D22);
        } else if (entry.level == 'warn') {
          color = const Color(0xFFFCD38D);
          background = const Color(0xFF3A2F1B);
        } else if (entry.level == 'success') {
          color = const Color(0xFF86EFAC);
          background = const Color(0xFF173A29);
        } else {
          color = mutedInkColor;
          background = const Color(0xFF161E26);
        }
      }
      return Align(
        alignment: isUser ? Alignment.centerRight : Alignment.centerLeft,
        child: Container(
          constraints: BoxConstraints(maxWidth: MediaQuery.of(context).size.width * 0.88),
          margin: const EdgeInsets.only(bottom: 8),
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 9),
          decoration: BoxDecoration(
            color: background,
            borderRadius: BorderRadius.circular(10),
            border: Border.all(color: panelRaisedColor),
          ),
          child: isUser
              ? SelectableText(entry.text, style: TextStyle(color: color, fontSize: 14, height: 1.35))
              : isAssistant
                  ? Row(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        const Padding(
                          padding: EdgeInsets.only(top: 2, right: 6),
                          child: Icon(Icons.smart_toy_outlined, size: 14, color: Color(0xFF72C7C1)),
                        ),
                        Flexible(child: MathMarkup(entry.text, color: color, fontSize: 13.5)),
                      ],
                    )
                  : MathMarkup(entry.text, color: color, fontSize: 13.5),
        ),
      );
    }
    return const SizedBox.shrink();
  }

  @override
  Widget build(BuildContext context) {
    final auto = state.automationRunning || state.mode == 'autopilot';
    return Column(
      children: [
        Container(
          color: panelColor,
          padding: const EdgeInsets.fromLTRB(12, 8, 8, 8),
          child: Row(
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      'Status: ${state.statusText}',
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(fontSize: 12, color: _statusColor()),
                    ),
                    const SizedBox(height: 2),
                    Text(
                      state.mcpReady ? 'MCP ready (${state.mcpTools.length} tools)' : 'MCP starting...',
                      style: const TextStyle(fontSize: 10, color: mutedInkColor),
                    ),
                  ],
                ),
              ),
              ChoiceChip(
                label: const Text('Chat', style: TextStyle(fontSize: 12)),
                selected: !auto,
                onSelected: (_) {
                  if (auto) state.stopAutopilot();
                },
              ),
              const SizedBox(width: 6),
              ChoiceChip(
                label: Text(auto ? 'Stop autopilot' : 'Autopilot', style: const TextStyle(fontSize: 12)),
                selected: auto,
                selectedColor: auto ? const Color(0xFF7F1D1D) : null,
                onSelected: (_) {
                  if (auto) {
                    state.stopAutopilot();
                  } else {
                    state.startAutopilot();
                  }
                },
              ),
            ],
          ),
        ),
        Expanded(
          child: ListView.builder(
            controller: _scroll,
            padding: const EdgeInsets.fromLTRB(12, 12, 12, 8),
            itemCount: state.chatEntries.length,
            itemBuilder: (context, index) => _buildEntry(context, state.chatEntries[index]),
          ),
        ),
        if (state.chatBusy)
          const Padding(
            padding: EdgeInsets.only(bottom: 4),
            child: Row(
              mainAxisAlignment: MainAxisAlignment.center,
              children: [
                SizedBox(width: 12, height: 12, child: CircularProgressIndicator(strokeWidth: 2)),
                SizedBox(width: 8),
                Text('Agent is working...', style: TextStyle(fontSize: 11, color: mutedInkColor)),
              ],
            ),
          ),
        Container(
          color: panelColor,
          padding: const EdgeInsets.fromLTRB(10, 8, 10, 8),
          child: Column(
            children: [
              Row(
                crossAxisAlignment: CrossAxisAlignment.end,
                children: [
                  Expanded(
                    child: TextField(
                      controller: _input,
                      minLines: 1,
                      maxLines: 5,
                      keyboardType: TextInputType.multiline,
                      textInputAction: TextInputAction.newline,
                      decoration: const InputDecoration(
                        hintText: 'Message the agent... (try: go autopilot, solve this question)',
                        hintMaxLines: 2,
                      ),
                    ),
                  ),
                  const SizedBox(width: 8),
                  FilledButton(
                    onPressed: state.chatBusy ? null : _send,
                    child: const Text('Send'),
                  ),
                ],
              ),
              Align(
                alignment: Alignment.centerRight,
                child: TextButton.icon(
                  onPressed: state.chatBusy ? null : () => state.resetChat(),
                  icon: const Icon(Icons.clear_all, size: 16),
                  label: const Text('Clear chat', style: TextStyle(fontSize: 12)),
                ),
              ),
            ],
          ),
        ),
      ],
    );
  }
}
