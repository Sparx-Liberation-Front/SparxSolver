import 'package:flutter/material.dart';
import 'package:flutter_math_fork/flutter_math.dart';

import '../theme.dart';

class MathMarkup extends StatelessWidget {
  const MathMarkup(this.value, {super.key, this.fontSize = 14, this.color = inkColor});

  final String value;
  final double fontSize;
  final Color color;

  @override
  Widget build(BuildContext context) {
    final parts = RegExp(r'(\$\$.*?\$\$|\$.*?\$|\\\(.*?\\\)|\\\[.*?\\\])', dotAll: true)
        .allMatches(value)
        .toList();
    if (parts.isEmpty) {
      return Text(value, style: TextStyle(color: color, fontSize: fontSize, height: 1.35));
    }

    final children = <Widget>[];
    var cursor = 0;
    for (final match in parts) {
      if (match.start > cursor) {
        children.add(Text(
          value.substring(cursor, match.start),
          style: TextStyle(color: color, fontSize: fontSize, height: 1.35),
        ));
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
      children.add(Text(
        value.substring(cursor),
        style: TextStyle(color: color, fontSize: fontSize, height: 1.35),
      ));
    }
    return Wrap(crossAxisAlignment: WrapCrossAlignment.center, children: children);
  }
}
