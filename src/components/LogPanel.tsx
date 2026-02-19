"use client";

import { useEffect, useRef } from "react";
import type { LogEntry } from "@/hooks/useMidenClient";

interface Props {
    logs: LogEntry[];
}

export default function LogPanel({ logs }: Props) {
    const bottomRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        bottomRef.current?.scrollIntoView({ behavior: "smooth" });
    }, [logs.length]);

    return (
        <div className="log-panel">
            {logs.length === 0 && (
                <div className="placeholder">Press &quot;Initialize&quot; to begin…</div>
            )}
            {logs.map((entry, i) => (
                <div key={i} className={`log-entry ${entry.type}`}>
                    <span style={{ opacity: 0.4, marginRight: "0.5rem" }}>
                        {new Date(entry.timestamp).toLocaleTimeString()}
                    </span>
                    {entry.text}
                </div>
            ))}
            <div ref={bottomRef} />
        </div>
    );
}
