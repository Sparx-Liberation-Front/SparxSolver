# mobile_app

Flutter WebView build of SparxSolver for Android and iOS.

## Desktop testing only

Windows desktop targets are included for local development testing only.
They are not built or released by any GitHub Actions workflow.

```bash
flutter pub get
flutter run -d windows
```

On Windows, the `flutter_inappwebview_windows` plugin needs NuGet on your PATH
and WebView2 runtime installed. See https://inappwebview.dev/docs/intro#setup-windows

Linux desktop is not included because `flutter_inappwebview` has no Linux WebView
implementation. Use the desktop engine (`npm start` in the repository root) or
Android/iOS for Linux-based testing.
