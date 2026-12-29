import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../models/app_models.dart';
import '../state/app_state.dart';
import '../theme.dart';
import '../widgets/math_markup.dart';

class BookworkPage extends StatelessWidget {
  const BookworkPage({super.key, required this.state});

  final SparxAppState state;

  Future<void> _showExport(BuildContext context, String title, String content) async {
    await showDialog<void>(
      context: context,
      builder: (context) => AlertDialog(
        title: Text(title),
        content: SizedBox(
          width: 560,
          child: SingleChildScrollView(child: SelectableText(content)),
        ),
        actions: [
          TextButton(
            onPressed: () {
              Clipboard.setData(ClipboardData(text: content));
              Navigator.pop(context);
              ScaffoldMessenger.of(context).showSnackBar(
                const SnackBar(content: Text('Copied to clipboard.'), duration: Duration(seconds: 2)),
              );
            },
            child: const Text('Copy'),
          ),
          TextButton(onPressed: () => Navigator.pop(context), child: const Text('Close')),
        ],
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return AnimatedBuilder(
      animation: state,
      builder: (context, _) {
        return Column(
          children: [
            Container(
              color: panelColor,
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
              child: Row(
                children: [
                  Expanded(
                    child: Text(
                      'Bookwork (${state.bookworks.length})',
                      style: const TextStyle(fontSize: 14, fontWeight: FontWeight.bold, color: inkColor),
                    ),
                  ),
                  TextButton.icon(
                    onPressed: state.bookworks.isEmpty
                        ? null
                        : () => _showExport(context, 'Bookwork Markdown', state.bookworkMarkdown()),
                    icon: const Icon(Icons.code, size: 16),
                    label: const Text('MD', style: TextStyle(fontSize: 12)),
                  ),
                  TextButton.icon(
                    onPressed: state.bookworks.isEmpty
                        ? null
                        : () => _showExport(context, 'Bookwork HTML', state.bookworkHtml()),
                    icon: const Icon(Icons.html, size: 16),
                    label: const Text('HTML', style: TextStyle(fontSize: 12)),
                  ),
                  TextButton.icon(
                    onPressed: state.bookworks.isEmpty
                        ? null
                        : () async {
                            final confirmed = await showDialog<bool>(
                              context: context,
                              builder: (context) => AlertDialog(
                                title: const Text('Clear all bookwork?'),
                                content: const Text('This deletes every saved bookwork entry.'),
                                actions: [
                                  TextButton(onPressed: () => Navigator.pop(context, false), child: const Text('Cancel')),
                                  FilledButton(onPressed: () => Navigator.pop(context, true), child: const Text('Clear all')),
                                ],
                              ),
                            );
                            if (confirmed == true) state.clearBookworks();
                          },
                    icon: const Icon(Icons.delete_sweep_outlined, size: 16, color: Color(0xFFF87171)),
                    label: const Text('Clear', style: TextStyle(fontSize: 12, color: Color(0xFFF87171))),
                  ),
                ],
              ),
            ),
            Expanded(
              child: state.bookworks.isEmpty
                  ? const Center(
                      child: Padding(
                        padding: EdgeInsets.all(24),
                        child: Text(
                          'No bookwork detected yet.',
                          style: TextStyle(color: mutedInkColor),
                        ),
                      ),
                    )
                  : ListView.builder(
                      padding: const EdgeInsets.fromLTRB(10, 10, 10, 20),
                      itemCount: state.bookworks.length,
                      itemBuilder: (context, index) => _BookworkItem(
                        key: ValueKey(state.bookworks[index].code),
                        state: state,
                        entry: state.bookworks[index],
                      ),
                    ),
            ),
          ],
        );
      },
    );
  }
}

class _BookworkItem extends StatefulWidget {
  const _BookworkItem({super.key, required this.state, required this.entry});

  final SparxAppState state;
  final BookworkEntry entry;

  @override
  State<_BookworkItem> createState() => _BookworkItemState();
}

class _BookworkItemState extends State<_BookworkItem> {
  late final TextEditingController _notes;

  @override
  void initState() {
    super.initState();
    _notes = TextEditingController(text: widget.entry.info);
  }

  @override
  void dispose() {
    _notes.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final entry = widget.entry;
    final steps = entry.working
        .split(RegExp(r'\r?\n'))
        .map((line) => line.trim())
        .where((line) => line.isNotEmpty)
        .toList();
    final savedLabel = entry.savedAt.isEmpty ? 'Time not recorded' : entry.savedAt;
    return Card(
      color: panelRaisedColor,
      margin: const EdgeInsets.only(bottom: 8),
      child: ExpansionTile(
        title: Text('Code ${entry.code}', style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 13)),
        subtitle: Padding(
          padding: const EdgeInsets.only(top: 4),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              MathMarkup('Answer: ${entry.answer}', fontSize: 12, color: const Color(0xFF72C7C1)),
              const SizedBox(height: 2),
              Text('Saved $savedLabel', style: const TextStyle(fontSize: 10, color: mutedInkColor)),
            ],
          ),
        ),
        childrenPadding: const EdgeInsets.fromLTRB(12, 0, 12, 12),
        children: [
          Align(
            alignment: Alignment.centerLeft,
            child: TextButton.icon(
              onPressed: () => widget.state.deleteBookwork(entry.code),
              icon: const Icon(Icons.delete_outline, size: 16, color: Color(0xFFF87171)),
              label: const Text('Delete', style: TextStyle(fontSize: 12, color: Color(0xFFF87171))),
            ),
          ),
          const Align(
            alignment: Alignment.centerLeft,
            child: Text('Working', style: TextStyle(fontSize: 12, fontWeight: FontWeight.bold, color: inkColor)),
          ),
          const SizedBox(height: 4),
          if (steps.isEmpty)
            const Align(
              alignment: Alignment.centerLeft,
              child: Text(
                'Working was not captured for this older entry.',
                style: TextStyle(fontSize: 12, color: mutedInkColor),
              ),
            )
          else
            ...steps.map((step) => Padding(
                  padding: const EdgeInsets.only(bottom: 4),
                  child: Align(
                    alignment: Alignment.centerLeft,
                    child: MathMarkup(step, fontSize: 12.5),
                  ),
                )),
          const SizedBox(height: 8),
          TextField(
            controller: _notes,
            minLines: 2,
            maxLines: 4,
            style: const TextStyle(fontSize: 12),
            decoration: const InputDecoration(labelText: 'Notes'),
          ),
          const SizedBox(height: 6),
          Align(
            alignment: Alignment.centerRight,
            child: FilledButton.tonal(
              onPressed: () => widget.state.updateBookworkInfo(entry.code, _notes.text),
              child: const Text('Save notes', style: TextStyle(fontSize: 12)),
            ),
          ),
        ],
      ),
    );
  }
}
