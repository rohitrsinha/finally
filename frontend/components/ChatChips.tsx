"use client";

export const CHAT_CHIPS = [
  "Analyze my portfolio",
  "What's my biggest risk?",
  "Buy 5 NVDA",
  "Add PYPL to my watchlist",
] as const;

export function ChatChips({
  onPick,
  disabled = false,
}: {
  onPick: (text: string) => void;
  disabled?: boolean;
}) {
  return (
    <div className="flex flex-wrap gap-2">
      {CHAT_CHIPS.map((text) => (
        <button
          key={text}
          type="button"
          data-testid="chat-chip"
          data-chip={text}
          disabled={disabled}
          onClick={() => onPick(text)}
          className="h-7 rounded-[4px] border border-line bg-panel px-2 text-[13px] text-fg hover:border-primary hover:bg-panel-hover focus-visible:border-primary focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50"
        >
          {text}
        </button>
      ))}
    </div>
  );
}
