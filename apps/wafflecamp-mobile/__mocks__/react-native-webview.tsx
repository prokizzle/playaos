// Mock react-native-webview for vitest
import React from 'react';

export const WebView = React.forwardRef((props: any, ref: any) =>
  React.createElement('div', { ...props, ref, 'data-testid': 'webview' })
);
WebView.displayName = 'WebView';

export default WebView;
