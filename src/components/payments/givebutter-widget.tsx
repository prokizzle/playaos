"use client";

interface GivebutterWidgetProps {
  widgetId: string;
  className?: string;
}

/**
 * Renders a Givebutter donation widget.
 * Uses dangerouslySetInnerHTML because TypeScript doesn't recognize custom elements.
 * This is safe because the widgetId is controlled by the application, not user input.
 *
 * Note: Givebutter widgets auto-adjust height during checkout. The widget's iframe
 * can be styled via CSS to fill available space using [id^="gbnp-"] selector.
 */
export function GivebutterWidget({ widgetId, className }: GivebutterWidgetProps) {
  // Sanitize widgetId to only allow alphanumeric characters
  const sanitizedId = widgetId.replace(/[^a-zA-Z0-9]/g, "");

  return (
    <>
      <style>
        {`
          .givebutter-widget-container {
            min-height: 600px;
          }
          .givebutter-widget-container givebutter-widget {
            display: block;
            width: 100%;
            min-height: 600px;
          }
          /* Target the Givebutter iframe */
          .givebutter-widget-container iframe[id^="gbnp-"] {
            min-height: 600px !important;
            height: 100% !important;
          }
        `}
      </style>
      <div
        className={`givebutter-widget-container ${className || ""}`}
        // biome-ignore lint/security/noDangerouslySetInnerHtml: required to render Givebutter web component with pre-validated ID
        dangerouslySetInnerHTML={{
          __html: `<givebutter-widget id="${sanitizedId}"></givebutter-widget>`,
        }}
      />
    </>
  );
}
