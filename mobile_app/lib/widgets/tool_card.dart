import 'package:flutter/material.dart';

import '../models/app_models.dart';
import '../theme.dart';
import '../utils/tool_format.dart';

class ToolCard extends StatelessWidget {
  const ToolCard({super.key, required this.entry});

  final ToolCallEntry entry;

  @override
  Widget build(BuildContext context) {
    final details = entry.details;
    final running = entry.running;
    final ok = entry.ok == true;
    final title = toolTitle(entry.name, entry.args, details: details);
    final errorText = !running && !ok ? toolErrorText(details) : '';
    final label = errorText.isNotEmpty ? '$title — ${clipText(errorText, 70)}' : title;
    final color = running
        ? mutedInkColor
        : ok
            ? const Color(0xFF4ADE80)
            : const Color(0xFFF87171);

    return Padding(
      padding: const EdgeInsets.only(bottom: 6),
      child: Material(
        color: panelColor,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(8),
          side: const BorderSide(color: panelRaisedColor),
        ),
        clipBehavior: Clip.antiAlias,
        child: Theme(
        data: Theme.of(context).copyWith(dividerColor: Colors.transparent),
        child: ExpansionTile(
          tilePadding: const EdgeInsets.symmetric(horizontal: 10),
          childrenPadding: const EdgeInsets.fromLTRB(10, 0, 10, 10),
          dense: true,
          initiallyExpanded: false,
          title: Row(
            children: [
              SizedBox(
                width: 16,
                height: 16,
                child: running
                    ? const CircularProgressIndicator(strokeWidth: 2, color: mutedInkColor)
                    : Icon(ok ? Icons.check : Icons.close, size: 16, color: color),
              ),
              const SizedBox(width: 8),
              Expanded(
                child: Text(
                  label,
                  maxLines: 2,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(fontSize: 12, color: running ? inkColor : color),
                ),
              ),
            ],
          ),
          children: [
            if (running)
              const Align(
                alignment: Alignment.centerLeft,
                child: Text('Running…', style: TextStyle(fontSize: 12, color: mutedInkColor)),
              )
            else ...[
              _ToolTable(rows: buildToolRows(entry.name, entry.args, ok: ok, details: details)),
              if (entry.name == 'playwright_batch')
                _BatchSteps(steps: buildBatchSteps(entry.args, details['result'] is Map ? Map<String, dynamic>.from(details['result'] as Map) : null)),
            ],
          ],
        ),
        ),
      ),
    );
  }
}

class _ToolTable extends StatelessWidget {
  const _ToolTable({required this.rows});

  final List<List<String>> rows;

  @override
  Widget build(BuildContext context) {
    return Table(
      columnWidths: const {0: IntrinsicColumnWidth(), 1: FlexColumnWidth()},
      border: const TableBorder(horizontalInside: BorderSide(color: panelRaisedColor, width: 0.5)),
      children: rows
          .map((row) => TableRow(children: [
                Padding(
                  padding: const EdgeInsets.fromLTRB(0, 4, 10, 4),
                  child: Text(row[0], style: const TextStyle(fontSize: 11, color: mutedInkColor)),
                ),
                Padding(
                  padding: const EdgeInsets.symmetric(vertical: 4),
                  child: SelectableText(
                    formatToolValue(row.length > 1 ? row[1] : ''),
                    style: const TextStyle(fontSize: 12, color: inkColor),
                  ),
                ),
              ]))
          .toList(),
    );
  }
}

class _BatchSteps extends StatelessWidget {
  const _BatchSteps({required this.steps});

  final List<BatchStep> steps;

  @override
  Widget build(BuildContext context) {
    if (steps.isEmpty) return const SizedBox.shrink();
    return Padding(
      padding: const EdgeInsets.only(top: 10),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const Text('Steps', style: TextStyle(fontSize: 12, fontWeight: FontWeight.bold, color: inkColor)),
          const SizedBox(height: 4),
          ...steps.map((step) => Padding(
                padding: const EdgeInsets.symmetric(vertical: 2),
                child: Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    SizedBox(width: 20, child: Text('${step.index}', style: const TextStyle(fontSize: 11, color: mutedInkColor))),
                    SizedBox(width: 48, child: Text(step.type, style: const TextStyle(fontSize: 11, color: inkColor))),
                    Expanded(
                      child: Text(
                        step.target,
                        style: const TextStyle(fontSize: 11, color: mutedInkColor),
                      ),
                    ),
                    const SizedBox(width: 6),
                    Flexible(
                      child: Text(
                        step.result,
                        textAlign: TextAlign.right,
                        style: TextStyle(
                          fontSize: 11,
                          color: step.failed ? const Color(0xFFF87171) : const Color(0xFF4ADE80),
                        ),
                      ),
                    ),
                  ],
                ),
              )),
        ],
      ),
    );
  }
}
