"use client";

import { useState, useTransition } from "react";

import { Button } from "@playaos/ui-kit";
import { Send } from "lucide-react";

interface MessageComposerProps {
  applicationId: string;
  sendMessageAction: (
    applicationId: string,
    subject: string,
    body: string,
  ) => Promise<{ success?: boolean; error?: string }>;
  onMessageSent?: () => void;
}

export function MessageComposer({ applicationId, sendMessageAction, onMessageSent }: MessageComposerProps) {
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(false);

    if (!subject.trim() || !body.trim()) {
      setError("Subject and message are required");
      return;
    }

    startTransition(async () => {
      const result = await sendMessageAction(applicationId, subject, body);

      if (result.error) {
        setError(result.error);
      } else {
        setSuccess(true);
        setSubject("");
        setBody("");
        onMessageSent?.();
      }
    });
  };

  return (
    <div className="rounded-lg bg-base-100 shadow">
      <div className="border-base-300 border-b p-6">
        <h2 className="font-semibold text-base-content text-lg">Send Message</h2>
      </div>
      <form onSubmit={handleSubmit} className="space-y-4 p-6">
        {error && <div className="rounded-md bg-error/10 p-3 text-error text-sm">{error}</div>}
        {success && <div className="rounded-md bg-success/10 p-3 text-sm text-success">Message sent successfully!</div>}

        <fieldset className="fieldset">
          <label className="fieldset-legend" htmlFor="subject">
            Subject
          </label>
          <input
            type="text"
            id="subject"
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            placeholder="Enter subject..."
            className="input input-bordered w-full bg-base-200"
            disabled={isPending}
          />
        </fieldset>

        <fieldset className="fieldset">
          <label className="fieldset-legend" htmlFor="body">
            Message
          </label>
          <textarea
            id="body"
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder="Write your message..."
            rows={4}
            className="textarea textarea-bordered w-full bg-base-200"
            disabled={isPending}
          />
        </fieldset>

        <Button
          variant="primary"
          className="w-full"
          type="submit"
          disabled={!subject.trim() || !body.trim()}
          loading={isPending}
        >
          {isPending ? (
            <span className="loading loading-spinner loading-sm" />
          ) : (
            <>
              <Send className="h-4 w-4" />
              Send Message
            </>
          )}
        </Button>

        <p className="text-center text-base-content/60 text-xs">The applicant can reply directly to this email.</p>
      </form>
    </div>
  );
}
