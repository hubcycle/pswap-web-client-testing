"use client";

interface Step {
    label: string;
    description: string;
}

interface Props {
    currentStepIndex: number;
    isProcessing: boolean;
    onAction: (stepIndex: number) => void;
}

const STEPS: Step[] = [
    { label: "Initialize", description: "Create faucets & Bob (local)" },
    { label: "Mint & Fund", description: "Mint to Wallet -> Consume (Approve 2 TXs)" },
    { label: "Create Swap Note", description: "Alice: 50 USDC → 150 ETH (Approve TX)" },
    { label: "Bob Fills Swap", description: "Bob consumes pswap note (Local)" },
    { label: "Alice Claims", description: "Alice consumes P2ID (Approve TX)" },
];

export default function ActionPanel({
    currentStepIndex,
    isProcessing,
    onAction,
}: Props) {
    return (
        <div className="action-panel">
            {STEPS.map((s, i) => {
                const isCompleted = i < currentStepIndex;
                const isActive = i === currentStepIndex && isProcessing;
                const isNext = i === currentStepIndex && !isProcessing;
                const isDisabled = i > currentStepIndex || (isProcessing && !isActive);

                let className = "action-btn";
                if (isCompleted) className += " completed";
                if (isActive) className += " active";

                return (
                    <button
                        key={i}
                        className={className}
                        disabled={isDisabled || isCompleted || isActive}
                        onClick={() => onAction(i)}
                    >
                        <span className="action-step">
                            {isCompleted ? "✓" : isActive ? <span className="spinner" /> : i + 1}
                        </span>
                        <span>
                            <strong>{s.label}</strong>
                            <br />
                            <span style={{ fontSize: "0.75rem", color: "var(--text-secondary)" }}>
                                {s.description}
                            </span>
                        </span>
                    </button>
                );
            })}
        </div>
    );
}
