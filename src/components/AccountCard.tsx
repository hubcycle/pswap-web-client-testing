"use client";

import type { AccountState } from "@/hooks/useMidenClient";

interface Props {
    account: AccountState;
    colorClass: string;
}

export default function AccountCard({ account, colorClass, onConnect, isWallet }: Props & { onConnect?: () => void; isWallet?: boolean }) {
    if (!account && onConnect) {
        return (
            <div className={`card account-card ${colorClass} empty-card`}>
                <div className="card-label">Account</div>
                <div className="connect-wrapper">
                    <button onClick={onConnect} className="btn-connect">
                        Connect Wallet
                    </button>
                </div>
            </div>
        );
    }

    if (!account) return null;

    const truncatedId =
        account.id.length > 16
            ? `${account.id.slice(0, 8)}…${account.id.slice(-6)}`
            : account.id;

    return (
        <div className={`card account-card ${colorClass}`}>
            <div className="card-label">Account</div>
            <div className="account-name">
                {account.name}
                {isWallet && <span className="account-badge wallet">Wallet</span>}
                {!isWallet && <span className="account-badge">Public</span>}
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
                    account.balances.map((b, i) => (
                        <div key={`${b.faucetId}-${i}`} className="balance-row">
                            <span className="balance-token">{b.symbol}</span>
                            <span className="balance-amount">{b.amount.toString()}</span>
                        </div>
                    ))
                )}
            </div>
        </div>
    );
}
