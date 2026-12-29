import 'package:flutter/material.dart';

/// Formats tool calls the same way as the desktop chat page (server/chat.js).
String clipText(Object? value, int max) {
  final text = (value ?? '').toString().replaceAll(RegExp(r'\s+'), ' ').trim();
  return text.length > max ? '${text.substring(0, max - 1)}…' : text;
}

String selectorLabel(Object? selector) {
  final text = (selector ?? '').toString().trim();
  final match = RegExp(r'''^\[data-ai-id=["']?([^"'\]]+)["']?\]$''').firstMatch(text);
  return match != null ? '#${match.group(1)}' : text;
}

String prettifyKey(String key) {
  final text = key.replaceAll('_', ' ');
  return text.isEmpty ? text : text[0].toUpperCase() + text.substring(1);
}

String formatToolValue(Object? value) {
  if (value == null || value == '') return '—';
  if (value is Map || value is List) return clipText(value.toString(), 400);
  return clipText(value, 400);
}

String toolTitle(String name, Map<String, dynamic> args, {Map<String, dynamic>? details}) {
  final result = details?['result'];
  final resultMap = result is Map ? Map<String, dynamic>.from(result) : null;
  final infoRaw = resultMap?['clicked'] ?? resultMap?['filled'];
  final info = infoRaw is Map ? Map<String, dynamic>.from(infoRaw) : null;
  final selector = selectorLabel(args['selector']);
  switch (name) {
    case 'playwright_click':
      if (info != null) {
        final label = clipText(info['text'] ?? info['ariaLabel'] ?? '', 36);
        final id = info['data_ai_id'] != null ? '#${info['data_ai_id']}' : selectorLabel(info['selector'] ?? args['selector']);
        return label.isNotEmpty ? 'Clicked "$label" ($id)' : 'Clicked $id';
      }
      return 'Clicked $selector';
    case 'playwright_fill':
      final id = info?['data_ai_id'] != null ? '#${info!['data_ai_id']}' : selectorLabel(args['selector']);
      return 'Filled $id with "${clipText(args['value'], 40)}"';
    case 'playwright_batch':
      final actions = args['actions'];
      final n = actions is List ? actions.length : 0;
      final ran = resultMap != null && resultMap['executed'] is num ? (resultMap['executed'] as num).toInt() : null;
      return ran != null ? 'Ran $ran/$n action${n == 1 ? '' : 's'}' : 'Ran $n action${n == 1 ? '' : 's'}';
    case 'get_screenshot_and_html':
      return args['selector'] != null && args['selector'].toString().isNotEmpty
          ? 'Took screenshot of ${selectorLabel(args['selector'])}'
          : 'Took screenshot and scanned page';
    case 'calculator_evaluate':
      return 'Calculated ${clipText(args['expression'], 44)}';
    case 'calculator_graph':
      return 'Graphed ${clipText(args['expression'], 44)}';
    case 'code_sandbox':
      return 'Ran ${args['language'] ?? 'javascript'} code';
    case 'calculate_answer':
      return 'Saved answer ${clipText(args['final_answer'], 36)}';
    case 'get_bookwork_answer':
      return 'Looked up bookwork ${clipText(args['bookwork_code'], 16)}';
    case 'set_mode':
      return 'Mode: ${clipText(args['mode'], 16)}';
    case 'task_done':
      return args['bookwork_code'] != null
          ? 'Marked task done (${clipText(args['bookwork_code'], 16)})'
          : 'Marked task done';
    default:
      return name;
  }
}

String toolErrorText(Map<String, dynamic> details) {
  final result = details['result'];
  if (result is Map) {
    if (result['error'] != null && result['error'].toString().isNotEmpty) return result['error'].toString();
    if (result['results'] is List) {
      for (final entry in result['results'] as List) {
        if (entry is Map && entry['ok'] == false) {
          final error = entry['error'] ?? (entry['result'] is Map ? entry['result']['error'] : null);
          if (error != null) return error.toString();
        }
      }
    }
  }
  if (details['resultText'] is String) return details['resultText'] as String;
  return '';
}

List<List<String>> buildToolRows(
  String name,
  Map<String, dynamic> args, {
  required bool ok,
  required Map<String, dynamic> details,
}) {
  final result = details['result'];
  final data = result is Map ? Map<String, dynamic>.from(result) : null;
  final infoRaw = data?['clicked'] ?? data?['filled'];
  final info = infoRaw is Map ? Map<String, dynamic>.from(infoRaw) : null;
  final rows = <List<String>>[];
  rows.add(['Tool', name]);
  rows.add(['Status', ok ? 'Success' : 'Failed']);

  if (info != null) {
    rows.add(['Element', '${info['tag'] ?? '—'}${info['role'] != null && info['role'].toString().isNotEmpty ? ' (${info['role']})' : ''}']);
    if (info['text'] != null && info['text'].toString().isNotEmpty) {
      rows.add(['Text', clipText(info['text'], 160)]);
    }
    if (info['ariaLabel'] != null &&
        info['ariaLabel'].toString().isNotEmpty &&
        info['ariaLabel'] != info['text']) {
      rows.add(['Aria label', clipText(info['ariaLabel'], 160)]);
    }
    rows.add(['Data AI ID', info['data_ai_id']?.toString().isNotEmpty == true ? info['data_ai_id'].toString() : '—']);
    if (info['slot'] != null && info['slot'].toString().isNotEmpty) rows.add(['Slot', info['slot'].toString()]);
    rows.add(['Selector', (info['selector'] ?? args['selector'] ?? '—').toString()]);
    if (data?['filled'] is Map && (data!['filled'] as Map)['value'] != null) {
      rows.add(['Value', clipText((data['filled'] as Map)['value'], 200)]);
    }
  } else if (args['selector'] != null && args['selector'].toString().isNotEmpty) {
    rows.add(['Selector', args['selector'].toString()]);
  }
  if (name == 'playwright_fill' && args['value'] != null && data?['filled'] == null) {
    rows.add(['Value', clipText(args['value'], 200)]);
  }

  if (name != 'playwright_click' && name != 'playwright_fill' && name != 'playwright_batch') {
    args.forEach((key, value) {
      if (value == null || value == '') return;
      rows.add([prettifyKey(key), formatToolValue(value)]);
    });
  }

  const handledKeys = {'clicked', 'filled', 'interactiveElements', 'htmlSnippet', 'note', 'error', 'status'};
  if (data != null) {
    if (data['error'] != null && data['error'].toString().isNotEmpty) {
      rows.add(['Error', clipText(data['error'], 400)]);
    }
    if (data['status'] != null && data['status'].toString().isNotEmpty) {
      rows.add(['Result', clipText(data['status'], 400)]);
    }
    if (name == 'playwright_batch') {
      final actions = args['actions'];
      final total = data['total'] ?? (actions is List ? actions.length : 0);
      final ran = data['executed'] ?? 0;
      final batchText = data['stopped_at'] != null
          ? 'Stopped at step ${data['stopped_at']} of $total'
          : 'Ran $ran of $total actions';
      rows.add(['Result', batchText]);
    }
    data.forEach((key, value) {
      if (handledKeys.contains(key)) return;
      if (name == 'playwright_batch' && const ['ok', 'executed', 'total', 'stopped_at', 'results'].contains(key)) return;
      if (key == 'interactiveElementCount') {
        rows.add([name == 'playwright_click' ? 'Elements after click' : 'Interactive elements', formatToolValue(value)]);
        return;
      }
      if (value == null || value == '' || value is Map || value is List) return;
      rows.add([prettifyKey(key), clipText(value, 400)]);
    });
  } else if (details['resultText'] is String && (details['resultText'] as String).isNotEmpty) {
    rows.add(['Output', clipText(details['resultText'], 500)]);
  }
  if (details['note'] != null && details['note'].toString().isNotEmpty) {
    rows.add(['Note', clipText(details['note'], 400)]);
  }
  if (details['imageCount'] != null) rows.add(['Screenshots', details['imageCount'].toString()]);
  return rows;
}

class BatchStep {
  BatchStep({required this.index, required this.type, required this.target, required this.result, required this.failed});

  final int index;
  final String type;
  final String target;
  final String result;
  final bool failed;
}

List<BatchStep> buildBatchSteps(Map<String, dynamic> args, Map<String, dynamic>? data) {
  final actions = args['actions'] is List ? args['actions'] as List : const [];
  final results = data != null && data['results'] is List ? data['results'] as List : const [];
  final rows = <BatchStep>[];
  for (var index = 0; index < actions.length; index++) {
    final action = actions[index] is Map ? Map<String, dynamic>.from(actions[index] as Map) : <String, dynamic>{};
    final entry = index < results.length && results[index] is Map
        ? Map<String, dynamic>.from(results[index] as Map)
        : <String, dynamic>{};
    final type = (action['type'] ?? entry['type'] ?? '').toString();
    final res = entry['result'] is Map ? Map<String, dynamic>.from(entry['result'] as Map) : null;
    final infoRaw = res?['clicked'] ?? res?['filled'];
    final info = infoRaw is Map ? Map<String, dynamic>.from(infoRaw) : null;
    var target = '';
    if (type == 'click' || type == 'fill') {
      if (info != null) {
        target = info['data_ai_id'] != null
            ? '#${info['data_ai_id']}'
            : (info['selector'] ?? selectorLabel(action['selector'])).toString();
        if (info['text'] != null && info['text'].toString().isNotEmpty) {
          target += ' "${clipText(info['text'], 24)}"';
        }
      } else {
        target = selectorLabel(action['selector']);
      }
      if (type == 'fill') target += ' = "${clipText(action['value'], 24)}"';
    } else if (type == 'wait') {
      target = '${action['wait_ms'] ?? action['ms'] ?? action['delay_ms'] ?? action['value'] ?? ''} ms';
    }
    var result = '—';
    final failed = entry['ok'] == false;
    if (failed) {
      result = clipText(entry['error'] ?? res?['error'] ?? 'Failed', 60);
    } else if (entry['ok'] == true) {
      result = type == 'wait' ? 'Waited' : 'OK';
    }
    rows.add(BatchStep(
      index: index + 1,
      type: type.isEmpty ? '—' : type,
      target: target.isEmpty ? '—' : target,
      result: result,
      failed: failed,
    ));
  }
  return rows;
}

Color badgeColor(String tag) {
  switch (tag) {
    case 'Good for Sparx':
      return const Color(0xFF4ADE80);
    case 'Not ideal':
    case 'No tools':
      return const Color(0xFFF87171);
    case 'Uses lots of quota':
    case 'Medium quota use':
      return const Color(0xFFF0B35B);
    case 'Powerful':
      return const Color(0xFFA78BFA);
    case 'Vision':
      return const Color(0xFF72B7D8);
    case 'Free':
      return const Color(0xFF4ADE80);
    default:
      return const Color(0xFF94A3B8);
  }
}
