import 'package:flutter/material.dart';

import 'pages/bookwork_page.dart';
import 'pages/browser_page.dart';
import 'pages/chat_page.dart';
import 'pages/logs_page.dart';
import 'pages/settings_page.dart';
import 'state/app_state.dart';
import 'theme.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  final state = SparxAppState();
  await state.load();
  runApp(SparxSolverApp(state: state));
}

class SparxSolverApp extends StatelessWidget {
  const SparxSolverApp({super.key, required this.state});

  final SparxAppState state;

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'SparxSolver',
      debugShowCheckedModeBanner: false,
      theme: buildAppTheme(),
      home: HomeShell(state: state),
    );
  }
}

class HomeShell extends StatefulWidget {
  const HomeShell({super.key, required this.state});

  final SparxAppState state;

  @override
  State<HomeShell> createState() => _HomeShellState();
}

class _HomeShellState extends State<HomeShell> {
  int _index = 0;
  late final List<Widget> _pages;

  SparxAppState get state => widget.state;

  @override
  void initState() {
    super.initState();
    _pages = [
      BrowserPage(state: state),
      ChatPage(state: state),
      BookworkPage(state: state),
      LogsPage(state: state),
      SettingsPage(state: state),
    ];
    state.addListener(_onState);
  }

  @override
  void dispose() {
    state.removeListener(_onState);
    super.dispose();
  }

  void _onState() {
    if (mounted) setState(() {});
  }

  @override
  Widget build(BuildContext context) {
    final auto = state.automationRunning || state.mode == 'autopilot';
    return Scaffold(
      appBar: AppBar(
        title: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Text('SparxSolver', style: TextStyle(fontWeight: FontWeight.bold)),
            Text(
              state.statusText,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: TextStyle(
                fontSize: 11,
                color: state.statusLevel == 'warn'
                    ? const Color(0xFFF0B35B)
                    : state.statusLevel == 'error'
                        ? const Color(0xFFF87171)
                        : mutedInkColor,
              ),
            ),
          ],
        ),
        actions: [
          Padding(
            padding: const EdgeInsets.only(right: 10),
            child: Chip(
              visualDensity: VisualDensity.compact,
              backgroundColor: auto ? const Color(0xFF5B1A1A) : panelRaisedColor,
              side: BorderSide.none,
              avatar: Icon(
                auto ? Icons.autorenew : Icons.chat_bubble_outline,
                size: 14,
                color: auto ? const Color(0xFFFCA5A5) : const Color(0xFF72C7C1),
              ),
              label: Text(
                auto ? 'Autopilot' : 'Chat',
                style: const TextStyle(fontSize: 11, color: inkColor),
              ),
            ),
          ),
        ],
      ),
      body: IndexedStack(index: _index, children: _pages),
      bottomNavigationBar: NavigationBar(
        selectedIndex: _index,
        onDestinationSelected: (value) => setState(() => _index = value),
        destinations: const [
          NavigationDestination(icon: Icon(Icons.public), label: 'Browser'),
          NavigationDestination(icon: Icon(Icons.forum_outlined), selectedIcon: Icon(Icons.forum), label: 'Chat'),
          NavigationDestination(icon: Icon(Icons.menu_book_outlined), selectedIcon: Icon(Icons.menu_book), label: 'Bookwork'),
          NavigationDestination(icon: Icon(Icons.terminal_outlined), selectedIcon: Icon(Icons.terminal), label: 'Logs'),
          NavigationDestination(icon: Icon(Icons.settings_outlined), selectedIcon: Icon(Icons.settings), label: 'Settings'),
        ],
      ),
    );
  }
}
