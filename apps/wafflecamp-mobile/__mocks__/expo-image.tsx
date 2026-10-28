// Mock expo-image for vitest — avoids native view manager requirement
import React from 'react';

export const Image = React.forwardRef((props: any, ref: any) =>
  React.createElement('img', { ...props, ref })
);
Image.displayName = 'Image';

export default { Image };
