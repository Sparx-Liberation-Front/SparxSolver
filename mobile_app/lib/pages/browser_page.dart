import 'package:flutter/material.dart';
import 'package:flutter_inappwebview/flutter_inappwebview.dart';

import '../state/app_state.dart';
import '../theme.dart';

class BrowserPage extends StatefulWidget {
  const BrowserPage({super.key, required this.state});

  final SparxAppState state;

  @override
  State<BrowserPage> createState() => _BrowserPageState();
}

class _BrowserPageState extends State<BrowserPage> {
  SparxAppState get state => widget.state;

  Future<void> _showCustomUrlDialog() async {
    final controller = TextEditingController(text: state.currentUrl);
    final result = await showDialog<String>(
      context: context,
      builder: (context) => AlertDialog(
        title: const Text('Open a homework website'),
        content: SizedBox(
          width: 420,
          child: TextField(
            controller: controller,
            autofocus: true,
            keyboardType: TextInputType.url,
            decoration: const InputDecoration(
              labelText: 'Website URL',
              hintText: 'https://example.com',
            ),
            onSubmitted: (value) => Navigator.pop(context, value),
          ),
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(context), child: const Text('Cancel')),
          FilledButton(onPressed: () => Navigator.pop(context, controller.text), child: const Text('Open')),
        ],
      ),
    );
    controller.dispose();
    if (result == null || result.trim().isEmpty) return;
    final opened = await state.openUrl(result);
    if (!opened && mounted) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('That URL is not valid. Use an http:// or https:// address.')),
      );
    }
  }

  void _selectSite(String id) {
    if (id == 'custom') {
      _showCustomUrlDialog();
      return;
    }
    for (final site in homeworkSites) {
      if (site.id == id) {
        state.openUrl(site.url);
        return;
      }
    }
  }

  String _currentLabel() {
    for (final site in homeworkSites) {
      if (site.id == state.currentSiteId) return site.label;
    }
    final uri = Uri.tryParse(state.currentUrl);
    return uri != null && uri.host.isNotEmpty ? uri.host : 'Custom URL';
  }

  @override
  Widget build(BuildContext context) {
    return Column(
      children: [
        Container(
          color: panelColor,
          padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 4),
          child: Row(
            children: [
              PopupMenuButton<String>(
                tooltip: 'Choose homework website',
                onSelected: _selectSite,
                itemBuilder: (context) => [
                  ...homeworkSites.map((site) => PopupMenuItem<String>(
                        value: site.id,
                        child: Row(
                          children: [
                            Icon(
                              site.id == state.currentSiteId ? Icons.radio_button_checked : Icons.radio_button_unchecked,
                              size: 16,
                            ),
                            const SizedBox(width: 8),
                            Text(site.label),
                          ],
                        ),
                      )),
                  const PopupMenuDivider(),
                  const PopupMenuItem<String>(
                    value: 'custom',
                    child: Row(
                      children: [
                        Icon(Icons.edit_location_alt_outlined, size: 16),
                        SizedBox(width: 8),
                        Text('Custom URL...'),
                      ],
                    ),
                  ),
                ],
                child: Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 6),
                  child: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      const Icon(Icons.language, size: 18, color: Color(0xFF72C7C1)),
                      const SizedBox(width: 6),
                      ConstrainedBox(
                        constraints: const BoxConstraints(maxWidth: 150),
                        child: Text(
                          _currentLabel(),
                          overflow: TextOverflow.ellipsis,
                          style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w600),
                        ),
                      ),
                      const Icon(Icons.arrow_drop_down, size: 18),
                    ],
                  ),
                ),
              ),
              IconButton(
                tooltip: 'Enter a URL',
                icon: const Icon(Icons.edit_outlined, size: 19),
                onPressed: _showCustomUrlDialog,
              ),
              Expanded(
                child: Text(
                  state.currentUrl,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: const TextStyle(fontSize: 11, color: mutedInkColor),
                ),
              ),
              IconButton(
                tooltip: 'Back',
                icon: const Icon(Icons.arrow_back, size: 19),
                onPressed: () => state.webViewController?.goBack(),
              ),
              IconButton(
                tooltip: 'Forward',
                icon: const Icon(Icons.arrow_forward, size: 19),
                onPressed: () => state.webViewController?.goForward(),
              ),
              IconButton(
                tooltip: 'Reload',
                icon: const Icon(Icons.refresh, size: 19),
                onPressed: () => state.webViewController?.reload(),
              ),
            ],
          ),
        ),
        Expanded(
          child: InAppWebView(
            initialUrlRequest: URLRequest(url: WebUri(state.currentUrl)),
            initialSettings: InAppWebViewSettings(
              javaScriptEnabled: true,
              domStorageEnabled: true,
              allowsBackForwardNavigationGestures: true,
            ),
            onWebViewCreated: (controller) {
              state.attachWebView(controller);
            },
            onLoadStart: (controller, url) {
              state.handlePageLoadStart();
            },
            onLoadStop: (controller, url) async {
              await state.injectEngine();
            },
            onReceivedError: (controller, request, error) {
              if (request.isForMainFrame == true) {
                state.addLog('Page load error: ${error.description}', 'error');
              }
            },
          ),
        ),
      ],
    );
  }
}
