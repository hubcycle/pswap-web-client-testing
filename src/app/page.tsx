"use client";

import { useCallback } from "react";
import { useMidenClient } from "@/hooks/useMidenClient";
import FaucetCard from "@/components/FaucetCard";
import AccountCard from "@/components/AccountCard";
import ActionPanel from "@/components/ActionPanel";
import LogPanel from "@/components/LogPanel";

export default function Home() {
    const {
        currentStepIndex,
        isProcessing,
        logs,
        faucets,
        alice,
        bob,
        initialize,
        mintAndFund,
        createSwapNote,
        bobConsumeSwap,
        aliceClaimPayback,
    } = useMidenClient();

    const handleAction = useCallback(
        (stepIndex: number) => {
            switch (stepIndex) {
                case 0:
                    initialize();
                    break;
                case 1:
                    mintAndFund();
                    break;
                case 2:
                    createSwapNote();
                    break;
                case 3:
                    bobConsumeSwap();
                    break;
                case 4:
                    aliceClaimPayback();
                    break;
            }
        },
        [initialize, mintAndFund, createSwapNote, bobConsumeSwap, aliceClaimPayback]
    );

    return (
        <div className="app-container">
            <header className="app-header">
                <h1>Miden PSwap Demo</h1>
                <p>Interactive partial swap flow on Miden testnet</p>
            </header>

            {/* Faucets Row */}
            <div className="section-title">Faucets</div>
            <div className="faucets-row">
                {faucets.length === 0 ? (
                    <>
                        <div className="card faucet-card tok1">
                            <div className="card-label">Faucet</div>
                            <div className="faucet-name">USDC</div>
                            <div className="placeholder">Not created yet</div>
                        </div>
                        <div className="card faucet-card tok2">
                            <div className="card-label">Faucet</div>
                            <div className="faucet-name">ETH</div>
                            <div className="placeholder">Not created yet</div>
                        </div>
                    </>
                ) : (
                    faucets.map((f) => <FaucetCard key={f.id} faucet={f} />)
                )}
            </div>

            {/* Accounts Row */}
            <div className="section-title">Accounts</div>
            <div className="accounts-grid">
                {alice ? (
                    <AccountCard account={alice} colorClass="alice" />
                ) : (
                    <div className="card account-card alice">
                        <div className="card-label">Account</div>
                        <div className="account-name">Alice</div>
                        <div className="placeholder">Not created yet</div>
                    </div>
                )}
                {bob ? (
                    <AccountCard account={bob} colorClass="bob" />
                ) : (
                    <div className="card account-card bob">
                        <div className="card-label">Account</div>
                        <div className="account-name">Bob</div>
                        <div className="placeholder">Not created yet</div>
                    </div>
                )}
            </div>

            {/* Main Grid: Actions + Logs */}
            <div className="main-grid">
                <div>
                    <div className="section-title">Actions</div>
                    <ActionPanel
                        currentStepIndex={currentStepIndex}
                        isProcessing={isProcessing}
                        onAction={handleAction}
                    />
                </div>
                <div>
                    <div className="section-title">Activity Log</div>
                    <div className="card">
                        <LogPanel logs={logs} />
                    </div>
                </div>
            </div>
        </div>
    );
}
