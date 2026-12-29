import 'package:flutter/material.dart';

import '../state/app_state.dart';
import '../theme.dart';

class LogsPage extends StatelessWidget {
  const LogsPage({super.key, required this.state});

  final SparxAppState state;

  @override
  Widget build(BuildContext context) {
    return AnimatedBuilder(
      animation: state,
      builder: (context, _) {
        final entries = state.logs.reversed.toList();
        return Column(
          children: [
            Container(
              color: panelColor,
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
              child: Row(
                children: [
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          'Live Logs (${state.logs.length})',
                          style: const TextStyle(fontSize: 14, fontWeight: FontWeight.bold, color: inkColor),
                        ),
                        Text(
                          state.mcpReady
                              ? 'MCP server ready (${state.mcpTools.length} tools)'
                              : 'MCP server starting...',
                          style: TextStyle(
                            fontSize: 10,
                            color: state.mcpReady ? const Color(0xFF4ADE80) : mutedInkColor,
                          ),
                        ),
                      ],
                    ),
                  ),
                  TextButton.icon(
                    onPressed: state.logs.isEmpty ? null : state.clearLogs,
                    icon: const Icon(Icons.delete_outline, size: 16),
                    label: const Text('Clear', style: TextStyle(fontSize: 12)),
                  ),
                ],
              ),
            ),
            Expanded(
              child: entries.isEmpty
                  ? const Center(
                      child: Text('No logs yet.', style: TextStyle(color: mutedInkColor)),
                    )
                  : ListView.builder(
                      padding: const EdgeInsets.all(8),
                      itemCount: entries.length,
                      itemBuilder: (context, index) {
                        final entry = entries[index];
                        return Padding(
                          padding: const EdgeInsets.symmetric(vertical: 2),
                          child: SelectableText(
                            entry.text,
                            style: TextStyle(
                              fontFamily: 'monospace',
                              fontSize: 11,
                              color: logColor(entry.text, entry.level),
                            ),
                          ),
                        );
                      },
                    ),
            ),
          ],
        );
      },
    );
  }
}
