interface SummerCampPitchProps {
  markdown: string;
}

export function SummerCampPitch({ markdown }: SummerCampPitchProps) {
  return (
    <div className="card border bg-base-100">
      <div className="card-body prose max-w-none">
        <h2 className="card-title">What to Expect</h2>
        {/* Render markdown as simple paragraphs — split on double newlines */}
        {markdown.split("\n\n").map((paragraph) => (
          <p key={paragraph.slice(0, 40)}>{paragraph}</p>
        ))}
      </div>
    </div>
  );
}
