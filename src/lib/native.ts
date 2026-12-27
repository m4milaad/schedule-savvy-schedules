/** True inside the Android app's WebView, false in every browser. */
export const isNativeApp = /Android.*wv/.test(navigator.userAgent);
