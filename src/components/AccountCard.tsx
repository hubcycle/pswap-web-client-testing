"use client";

import type { AccountState } from "@/hooks/useMidenClient";

interface Props {
    account: AccountState;
    colorClass: string;
}

export default function AccountCard({ account, colorClass }: Props) {
    const truncatedId =
        account.id.length > 16
            ? `${account.id.slice(0, 8)}…${account.id.slice(-6)}`
            : account.id;

    return (
        <div className={`card account-card ${colorClass}`}>
            <div className="card-label">Account</div>
            <div className="account-name">
                {account.name}
                <span className="account-badge">Public</span>
            </div>
            <div className="account-id" title={account.id}>
                {truncatedId}
            </div>
            <div className="balances">
                {account.balances.length === 0 ? (
                    <div className="balance-row">
                        <span className="balance-token">No tokens yet</span>
                    </div>
                ) : (
                    account.balances.map((b) => (
                        <div key={b.faucetId} className="balance-row">
                            <span className="balance-token">{b.symbol}</span>
                            <span className="balance-amount">{b.amount.toString()}</span>
                        </div>
                    ))
                )}
            </div>
        </div>
    );
}
