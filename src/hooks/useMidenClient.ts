"use client";

import { AccountComponent } from "@miden-sdk/miden-sdk";
import { useState, useCallback, useRef, useMemo } from "react";

// ---------------------------------------------------------------------------
// Types (SDK types exist at runtime via dynamic import; we define shapes here)
// ---------------------------------------------------------------------------

export interface TokenBalance {
    faucetId: string;
    symbol: string;
    amount: bigint;
}

export interface AccountState {
    id: string;
    name: string;
    balances: TokenBalance[];
}

export interface FaucetState {
    id: string;
    symbol: string;
    totalSupply: bigint;
    colorClass: string;
}

export type FlowStep =
    | "idle"
    | "initializing"
    | "initialized"
    | "minting"
    | "minted"
    | "creating-swap"
    | "swap-created"
    | "consuming-swap"
    | "swap-consumed"
    | "claiming-payback"
    | "payback-claimed";

export interface LogEntry {
    text: string;
    type: "info" | "success" | "error";
    timestamp: number;
}

// ---------------------------------------------------------------------------
// Hook
// ---------------------------------------------------------------------------

const RPC_URL = "https://rpc.testnet.miden.io";

export function useMidenClient() {
    // SDK references (not in React state — they're opaque WASM handles)
    const sdkRef = useRef<Record<string, any> | null>(null);
    const clientRef = useRef<any>(null);
    const faucetAIdRef = useRef<any>(null);
    const faucetBIdRef = useRef<any>(null);
    const aliceIdRef = useRef<any>(null);
    const bobIdRef = useRef<any>(null);
    const pswapNoteRef = useRef<any>(null);
    const paybackNoteDetailsRef = useRef<any>(null);

    // React state for UI
    const [step, setStep] = useState<FlowStep>("idle");
    const [logs, setLogs] = useState<LogEntry[]>([]);
    const [faucets, setFaucets] = useState<FaucetState[]>([]);
    const [alice, setAlice] = useState<AccountState | null>(null);
    const [bob, setBob] = useState<AccountState | null>(null);

    const log = useCallback((text: string, type: LogEntry["type"] = "info") => {
        setLogs((prev) => [...prev, { text, type, timestamp: Date.now() }]);
    }, []);

    // -- Helpers --

    const waitForTx = useCallback(
        async (txId: string) => {
            const sdk = sdkRef.current!;
            const client = clientRef.current!;
            const maxWait = 120_000;
            const interval = 3_000;
            let elapsed = 0;
            while (true) {
                if (elapsed >= maxWait)
                    throw new Error(`Timeout waiting for TX ${txId}`);
                await client.syncState();
                const uncommitted = await client.getTransactions(
                    sdk.TransactionFilter.uncommitted()
                );
                const ids: string[] = [];
                for (let i = 0; i < uncommitted.length; i++) {
                    ids.push(uncommitted[i].id().toHex());
                }
                if (!ids.includes(txId)) break;
                await new Promise((r) => setTimeout(r, interval));
                elapsed += interval;
            }
        },
        []
    );

    const executeAndApply = useCallback(
        async (accountId: any, txRequest: any) => {
            const sdk = sdkRef.current!;
            const client = clientRef.current!;
            const result = await client.executeTransaction(accountId, txRequest);
            const prover = sdk.TransactionProver.newLocalProver();
            const proven = await client.proveTransaction(result, prover);
            const height = await client.submitProvenTransaction(proven, result);
            return client.applyTransaction(result, height);
        },
        []
    );

    const readBalances = useCallback(
        async (accountId: any, faucetAStr: string, faucetBStr: string) => {
            const client = clientRef.current!;
            const account = await client.getAccount(accountId);
            if (!account) return [];
            const assets = account.vault().fungibleAssets();
            const balances: TokenBalance[] = [];
            for (let i = 0; i < assets.length; i++) {
                const a = assets[i];
                const fid = a.faucetId().toString();
                balances.push({
                    faucetId: fid,
                    symbol: fid === faucetAStr ? "USDC" : fid === faucetBStr ? "ETH" : "???",
                    amount: a.amount(),
                });
            }
            return balances;
        },
        []
    );

    // ===========================================================================
    // Step 1: Initialize SDK + create faucets + create wallets
    // ===========================================================================
    const initialize = useCallback(async () => {
        setStep("initializing");
        try {
            log("Loading Miden SDK…");
            const sdk = await import("@miden-sdk/miden-sdk");
            sdkRef.current = sdk as unknown as Record<string, any>;
            log("SDK loaded ✓");

            log(`Connecting to RPC: ${RPC_URL}`);
            const storeName = `pswap_${Date.now()}`;
            const client = await (sdk as any).WebClient.createClient(
                RPC_URL,
                undefined,
                undefined,
                storeName
            );
            clientRef.current = client;
            log("Client connected ✓");

            // Create faucets
            log("Creating Faucet A (USDC)…");
            const faucetA = await client.newFaucet(
                (sdk as any).AccountStorageMode.public(),
                false,
                "USDC",
                8,
                BigInt(10_000_000)
            );
            faucetAIdRef.current = faucetA.id();
            const faucetAStr = faucetA.id().toString();
            log(`  → Faucet A: ${faucetAStr}`);

            log("Creating Faucet B (ETH)…");
            const faucetB = await client.newFaucet(
                (sdk as any).AccountStorageMode.public(),
                false,
                "ETH",
                8,
                BigInt(10_000_000)
            );
            faucetBIdRef.current = faucetB.id();
            const faucetBStr = faucetB.id().toString();
            log(`  → Faucet B: ${faucetBStr}`);

            setFaucets([
                { id: faucetAStr, symbol: "USDC", totalSupply: BigInt(10_000_000), colorClass: "tok1" },
                { id: faucetBStr, symbol: "ETH", totalSupply: BigInt(10_000_000), colorClass: "tok2" },
            ]);

            // Create wallets
            log("Creating Alice (public wallet)…");
            const aliceAcc = await client.newWallet(
                (sdk as any).AccountStorageMode.public(),
                true,
                0
            );
            aliceIdRef.current = aliceAcc.id();
            const aliceStr = aliceAcc.id().toString();
            log(`  → Alice: ${aliceStr}`);

            log("Creating Bob (public wallet + ExtendedBasicWallet)…");

            // 1. Fetch and deserialize the custom .masp package
            log("  Loading ExtendedBasicWallet package…");
            const maspResponse = await fetch("/basic_wallet.masp");
            const maspBytes = new Uint8Array(await maspResponse.arrayBuffer());
            const pkg = sdk.Package.deserialize(maspBytes);
            log("  Package deserialized ✓");

            const emptySlots = new sdk.StorageSlotArray();
            const extendedWalletComponent = sdk.AccountComponent.fromPackage(pkg, emptySlots)
                .withSupportsAllTypes();
            log("  ExtendedBasicWallet component created ✓");

            // 3. Generate auth key (Falcon512)
            const bobSecretKey = sdk.AuthSecretKey.rpoFalconWithRNG();
            const bobAuthComponent = sdk.AccountComponent.createAuthComponentFromSecretKey(bobSecretKey);

            // 4. Build the account with AccountBuilder
            const bobSeed = new Uint8Array(32);
            crypto.getRandomValues(bobSeed);
            const bobBuildResult = new sdk.AccountBuilder(bobSeed)
                .accountType(sdk.AccountType.RegularAccountImmutableCode)
                .storageMode(sdk.AccountStorageMode.public())
                .withComponent(extendedWalletComponent)
                .withBasicWalletComponent()
                .withNoAuthComponent()
                .build();
            const bobAcc = bobBuildResult.account;

            // 5. Register the account and secret key with the client
            await client.newAccount(bobAcc, false);
            await client.addAccountSecretKeyToWebStore(bobAcc.id(), bobSecretKey);
            log("  Account registered with client ✓");

            bobIdRef.current = bobAcc.id();
            const bobStr = bobAcc.id().toString();
            log(`  → Bob: ${bobStr}`);

            setAlice({ id: aliceStr, name: "Alice", balances: [] });
            setBob({ id: bobStr, name: "Bob", balances: [] });

            log("All accounts created ✓", "success");
            setStep("initialized");
        } catch (err: unknown) {
            log(`Error: ${err instanceof Error ? err.message : String(err)}`, "error");
            setStep("idle");
        }
    }, [log]);

    // ===========================================================================
    // Step 2: Mint + consume (fund Alice with USDC, Bob with ETH)
    // ===========================================================================
    const mintAndFund = useCallback(async () => {
        setStep("minting");
        try {
            const sdk = sdkRef.current!;
            const client = clientRef.current!;
            const faucetAStr = faucetAIdRef.current.toString();
            const faucetBStr = faucetBIdRef.current.toString();

            // Mint 100 USDC → Alice
            log("Minting 100 USDC → Alice…");
            const mintReqA = client.newMintTransactionRequest(
                aliceIdRef.current,
                faucetAIdRef.current,
                sdk.NoteType.Public,
                BigInt(100)
            );
            const expectedA = mintReqA.expectedOutputOwnNotes();
            const mintNoteIdA = expectedA[0].id().toString();
            log(`  Note ID: ${mintNoteIdA}`);
            const mintUpdateA = await executeAndApply(faucetAIdRef.current, mintReqA);
            const mintTxA = mintUpdateA.executedTransaction().id().toHex();
            log(`  TX Hash: ${mintTxA}`);
            await waitForTx(mintTxA);
            log("  Committed ✓");

            // Alice consumes the minted note
            log("Alice consuming minted note…");
            log(`  Note ID: ${mintNoteIdA}`);
            const recordA = await client.getInputNote(mintNoteIdA);
            if (!recordA) throw new Error(`Note ${mintNoteIdA} not found`);
            const noteA = recordA.toNote();
            const consumeReqA = client.newConsumeTransactionRequest([noteA]);
            const consumeUpdateA = await executeAndApply(aliceIdRef.current, consumeReqA);
            const consumeTxA = consumeUpdateA.executedTransaction().id().toHex();
            log(`  TX Hash: ${consumeTxA}`);
            await waitForTx(consumeTxA);
            log("  Alice funded: 100 USDC ✓", "success");

            // Mint 500 ETH → Bob
            log("Minting 500 ETH → Bob…");
            const mintReqB = client.newMintTransactionRequest(
                bobIdRef.current,
                faucetBIdRef.current,
                sdk.NoteType.Public,
                BigInt(500)
            );
            const expectedB = mintReqB.expectedOutputOwnNotes();
            const mintNoteIdB = expectedB[0].id().toString();
            log(`  Note ID: ${mintNoteIdB}`);
            const mintUpdateB = await executeAndApply(faucetBIdRef.current, mintReqB);
            const mintTxB = mintUpdateB.executedTransaction().id().toHex();
            log(`  TX Hash: ${mintTxB}`);
            await waitForTx(mintTxB);
            log("  Committed ✓");

            // Bob consumes the minted note
            log("Bob consuming minted note…");
            log(`  Note ID: ${mintNoteIdB}`);
            const recordB = await client.getInputNote(mintNoteIdB);
            if (!recordB) throw new Error(`Note ${mintNoteIdB} not found`);
            const noteB = recordB.toNote();
            const consumeReqB = client.newConsumeTransactionRequest([noteB]);
            const consumeUpdateB = await executeAndApply(bobIdRef.current, consumeReqB);
            const consumeTxB = consumeUpdateB.executedTransaction().id().toHex();
            log(`  TX Hash: ${consumeTxB}`);
            await waitForTx(consumeTxB);
            log("  Bob funded: 500 ETH ✓", "success");

            // Update UI balances
            const aliceBalances = await readBalances(aliceIdRef.current, faucetAStr, faucetBStr);
            const bobBalances = await readBalances(bobIdRef.current, faucetAStr, faucetBStr);
            setAlice((prev) => prev && { ...prev, balances: aliceBalances });
            setBob((prev) => prev && { ...prev, balances: bobBalances });

            setStep("minted");
        } catch (err: unknown) {
            log(`Error: ${err instanceof Error ? err.message : String(err)}`, "error");
            setStep("initialized");
        }
    }, [log, executeAndApply, waitForTx, readBalances]);

    // ===========================================================================
    // Step 3: Alice creates pswap (offer 50 USDC, request 150 ETH)
    // ===========================================================================
    const createSwapNote = useCallback(async () => {
        setStep("creating-swap");
        try {
            const sdk = sdkRef.current!;
            const client = clientRef.current!;
            const faucetAStr = faucetAIdRef.current.toString();
            const faucetBStr = faucetBIdRef.current.toString();

            await client.syncState();

            log("Alice creating PSwap (Public Note): 50 USDC → 150 ETH…");
            const pswapReq = client.newPswapCreateTransactionRequest(
                aliceIdRef.current,
                faucetAIdRef.current,
                BigInt(50),
                faucetBIdRef.current,
                BigInt(150),
                sdk.NoteType.Public
            );
            const expectedNotes = pswapReq.expectedOutputOwnNotes();

            const pswapNoteId = expectedNotes[0].id().toString();
            log(`  PSwap Note ID: ${pswapNoteId}`);
            const createUpdate = await executeAndApply(aliceIdRef.current, pswapReq);
            const createTxId = createUpdate.executedTransaction().id().toHex();
            log(`  TX Hash: ${createTxId}`);
            await waitForTx(createTxId);
            log("  PSwap note created ✓", "success");

            // Store the pswap note for Bob
            const pswapNote = expectedNotes[0];

            if (!pswapNote) {
                throw new Error("Failed to retrieve created pSwap note");
            }
            pswapNoteRef.current = pswapNote;

            // Update Alice's balances
            const aliceBalances = await readBalances(aliceIdRef.current, faucetAStr, faucetBStr);
            setAlice((prev) => prev && { ...prev, balances: aliceBalances });

            setStep("swap-created");
        } catch (err: unknown) {
            log(`Error: ${err instanceof Error ? err.message : String(err)}`, "error");
            setStep("minted");
        }
    }, [log, executeAndApply, waitForTx, readBalances]);

    // ===========================================================================
    // Step 4: Bob consumes the pswap note
    // ===========================================================================
    const bobConsumeSwap = useCallback(async () => {
        setStep("consuming-swap");
        try {
            const sdk = sdkRef.current!;
            const client = clientRef.current!;
            const faucetAStr = faucetAIdRef.current.toString();
            const faucetBStr = faucetBIdRef.current.toString();

            log("Bob consuming PSwap note (150 ETH)…");
            const consumeReq = client.newPswapConsumeTransactionRequest(
                pswapNoteRef.current,
                bobIdRef.current,
                BigInt(150),
                BigInt(0)
            );

            // Capture expected known note (the payback P2ID note for Alice)
            // Note: In some versions this might be in expectedOutputNotes or similar
            const futureNotes = consumeReq.expectedFutureNotes();
            if (futureNotes.length > 0) {
                // Store the note details so Alice knows what to look for
                paybackNoteDetailsRef.current = futureNotes.map(
                    (fn: any) => fn.noteDetails
                );
            }

            const consumeUpdate = await executeAndApply(bobIdRef.current, consumeReq);
            const consumeTxId = consumeUpdate.executedTransaction().id().toHex();
            log(`  TX Hash: ${consumeTxId}`);
            if (paybackNoteDetailsRef.current?.length > 0) {
                const paybackId = paybackNoteDetailsRef.current[0].id().toString();
                log(`  P2ID Payback Note ID: ${paybackId}`);
            }
            await waitForTx(consumeTxId);
            log("  Bob received 50 USDC, sent 150 ETH ✓", "success");

            // Update balances
            const aliceBalances = await readBalances(aliceIdRef.current, faucetAStr, faucetBStr);
            const bobBalances = await readBalances(bobIdRef.current, faucetAStr, faucetBStr);
            setAlice((prev) => prev && { ...prev, balances: aliceBalances });
            setBob((prev) => prev && { ...prev, balances: bobBalances });

            setStep("swap-consumed");
        } catch (err: unknown) {
            log(`Error: ${err instanceof Error ? err.message : String(err)}`, "error");
            setStep("swap-created");
        }
    }, [log, executeAndApply, waitForTx, readBalances]);

    // ===========================================================================
    // Step 5: Alice claims P2ID payback (receives 150 ETH)
    // ===========================================================================
    const aliceClaimPayback = useCallback(async () => {
        setStep("claiming-payback");
        try {
            const sdk = sdkRef.current!;
            const client = clientRef.current!;
            const faucetAStr = faucetAIdRef.current.toString();
            const faucetBStr = faucetBIdRef.current.toString();

            await client.syncState();

            log("Alice consuming P2ID payback note…");
            const details = paybackNoteDetailsRef.current;
            const paybackNoteId = details[0].id().toString();
            log(`  Looking for Note ID: ${paybackNoteId}`);

            // getConsumableNotes acts on Option<AccountId> which consumes the JS object.
            // We must create a fresh copy to avoid invalidating aliceIdRef.current.
            const aliceIdQuery = sdk.AccountId.fromHex(aliceIdRef.current.toString());
            const consumableNotes = await client.getConsumableNotes(aliceIdQuery);
            const targetRecord = consumableNotes.find(
                (n: any) => n.inputNoteRecord().id().toString() === paybackNoteId
            );

            if (!targetRecord) {
                throw new Error(`Payback note ${paybackNoteId} not found in consumable notes`);
            }

            const paybackNote = targetRecord.inputNoteRecord().toNote();
            const paybackReq = client.newConsumeTransactionRequest([paybackNote]);
            const paybackUpdate = await executeAndApply(aliceIdRef.current, paybackReq);
            const paybackTxId = paybackUpdate.executedTransaction().id().toHex();
            log(`  TX Hash: ${paybackTxId}`);
            await waitForTx(paybackTxId);
            log("  Alice received 150 ETH ✓", "success");

            // Final balances
            const aliceBalances = await readBalances(aliceIdRef.current, faucetAStr, faucetBStr);
            const bobBalances = await readBalances(bobIdRef.current, faucetAStr, faucetBStr);
            setAlice((prev) => prev && { ...prev, balances: aliceBalances });
            setBob((prev) => prev && { ...prev, balances: bobBalances });

            log("═══ PSwap flow complete ═══", "success");
            log(`Alice: 50 USDC, 150 ETH`, "success");
            log(`Bob:   50 USDC, 350 ETH`, "success");

            setStep("payback-claimed");
        } catch (err: unknown) {
            log(`Error: ${err instanceof Error ? err.message : String(err)}`, "error");
            setStep("swap-consumed");
        }
    }, [log, executeAndApply, waitForTx, readBalances]);

    // ===========================================================================
    // Computed
    // ===========================================================================
    const currentStepIndex = useMemo(() => {
        const map: Record<FlowStep, number> = {
            idle: 0,
            initializing: 0,
            initialized: 1,
            minting: 1,
            minted: 2,
            "creating-swap": 2,
            "swap-created": 3,
            "consuming-swap": 3,
            "swap-consumed": 4,
            "claiming-payback": 4,
            "payback-claimed": 5,
        };
        return map[step];
    }, [step]);

    const isProcessing = useMemo(
        () =>
            [
                "initializing",
                "minting",
                "creating-swap",
                "consuming-swap",
                "claiming-payback",
            ].includes(step),
        [step]
    );

    return {
        step,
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
    };
}
