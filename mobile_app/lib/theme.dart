import 'package:flutter/material.dart';

const inkColor = Color(0xFFE8EEF5);
const mutedInkColor = Color(0xFFAAB7C5);
const backgroundColor = Color(0xFF10161D);
const panelColor = Color(0xFF1B242D);
const panelRaisedColor = Color(0xFF26333E);
const accentColor = Color(0xFF2F9E9A);
const accentStrongColor = Color(0xFF237A78);

ThemeData buildAppTheme() {
  return ThemeData.dark().copyWith(
    scaffoldBackgroundColor: backgroundColor,
    colorScheme: const ColorScheme.dark(
      primary: accentColor,
      secondary: Color(0xFF72C7C1),
      surface: panelColor,
      onPrimary: Colors.white,
      onSurface: inkColor,
    ),
    appBarTheme: const AppBarTheme(backgroundColor: panelColor, foregroundColor: inkColor),
    drawerTheme: const DrawerThemeData(backgroundColor: panelColor),
    cardColor: panelColor,
    bottomNavigationBarTheme: const BottomNavigationBarThemeData(
      backgroundColor: panelColor,
      selectedItemColor: Color(0xFF72C7C1),
      unselectedItemColor: mutedInkColor,
    ),
    navigationBarTheme: NavigationBarThemeData(
      backgroundColor: panelColor,
      indicatorColor: accentStrongColor.withValues(alpha: 0.55),
      labelTextStyle: WidgetStateProperty.resolveWith(
        (states) => TextStyle(
          fontSize: 11,
          color: states.contains(WidgetState.selected) ? inkColor : mutedInkColor,
        ),
      ),
      iconTheme: WidgetStateProperty.resolveWith(
        (states) => IconThemeData(
          color: states.contains(WidgetState.selected) ? const Color(0xFF72C7C1) : mutedInkColor,
        ),
      ),
    ),
    elevatedButtonTheme: ElevatedButtonThemeData(
      style: ElevatedButton.styleFrom(backgroundColor: accentStrongColor, foregroundColor: Colors.white),
    ),
    inputDecorationTheme: const InputDecorationTheme(
      border: OutlineInputBorder(),
      isDense: true,
    ),
  );
}

Color logColor(String text, String level) {
  if (level == 'error' || text.contains('[JS ERR]') || text.contains('Error')) {
    return const Color(0xFFF87171);
  }
  if (level == 'warn' || text.contains('[JS WARN]')) return const Color(0xFFF0B35B);
  if (level == 'success' || text.contains('✓ Question Finished')) return const Color(0xFF4ADE80);
  if (text.contains('🤖 AI Tool:') || text.contains('AI Tool:')) return const Color(0xFF72B7D8);
  return const Color(0xFFB8C4D2);
}
