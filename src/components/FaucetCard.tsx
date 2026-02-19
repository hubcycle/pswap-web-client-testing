"use client";

import type { FaucetState } from "@/hooks/useMidenClient";

interface Props {
    faucet: FaucetState;
}

export default function FaucetCard({ faucet }: Props) {
    const truncatedId =
        faucet.id.length > 16
            ? `${faucet.id.slice(0, 8)}…${faucet.id.slice(-6)}`
            : faucet.id;

    return (
        <div className={`card faucet-card ${faucet.colorClass}`}>
            <div className="card-label">Faucet</div>
            <div className="faucet-name">{faucet.symbol}</div>
            <div className="faucet-id" title={faucet.id}>
                {truncatedId}
            </div>
            <div className="faucet-supply">
                {faucet.totalSupply.toLocaleString()}
            </div>
            <div className="faucet-supply-label">Total Supply</div>
        </div>
    );
}
