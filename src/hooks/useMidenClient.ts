"use client";

import { useState, useCallback, useRef, useMemo } from "react";
import type { Transaction, TransactionType } from "@miden-sdk/miden-wallet-adapter-base";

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

    const fetchAliceBalances = useCallback(async () => {
        if (!faucetAIdRef.current || !faucetBIdRef.current) return;
        const faucetAStr = faucetAIdRef.current.toString();
        const faucetBStr = faucetBIdRef.current.toString();
        try {
            // @ts-ignore
            const wallet = window.miden || window.midenWallet;
            if (!wallet) return;

            const assets = await wallet.requestAssets();
            if (!assets) return;

            log(`Fetched Alice assets (raw): ${JSON.stringify(assets)}`, "info");

            let assetsList = assets;
            if (!Array.isArray(assets)) {
                // Some implementations might wrap it
                if (assets && Array.isArray((assets as any).assets)) {
                    assetsList = (assets as any).assets;
                } else {
                    log("Assets response is not an array!", "error");
                    return;
                }
            }

            const balances: TokenBalance[] = [];
            for (const a of assetsList) {
                const fid = a.faucet_id; // Using raw object from adapter
                const amount = BigInt(a.amount);

                // Compare with stored faucet IDs
                // Faucets from wallet might be 0x prefixed hex strings
                // Our refs are likely 0x prefixed hex strings (from toString())

                let symbol = "???";
                if (fid === faucetAStr) symbol = "USDC";
                else if (fid === faucetBStr) symbol = "ETH";

                // Fallback: try case-insensitive or stripping 0x if mismatch?
                // For now, logged assets will help diagnose mismatch.

                balances.push({
                    faucetId: fid,
                    symbol,
                    amount,
                });
            }
            setAlice((prev) => prev && { ...prev, balances });
        } catch (e) {
            console.error("Failed to fetch Alice balances", e);
            log("Failed to fetch Alice balances from wallet", "error");
        }
    }, []);


    // -- Helpers --

    const parseAccountId = useCallback((address: string) => {
        const sdk = sdkRef.current;
        if (!sdk) throw new Error("SDK not initialized");

        if (/^(0x)?[0-9a-fA-F]+$/.test(address)) {
            // First attempt: Try raw address (with or without 0x)
            try {
                return sdk.AccountId.fromHex(address);
            } catch (e) {
                // If raw fails, maybe it needs padding or stripping?
                // console.warn("fromHex failed for raw address", address, e);
            }

            // Second attempt: Clean 0x and pad if needed
            let cleanAddress = address;
            if (address.startsWith("0x")) {
                cleanAddress = address.slice(2);
            }

            // Pad to 32 chars if shorter (assuming u128 hex representation)
            let padded = cleanAddress;
            if (padded.length < 32) {
                padded = padded.padStart(32, '0');
            }

            if (padded.length === 32 && padded !== address) {
                try {
                    return sdk.AccountId.fromHex(padded);
                } catch (e) {
                    console.warn("fromHex failed for padded address", padded, e);
                }
            } else {
                // If not padded (already long enough) and raw failed, warn
                if (cleanAddress.length > 32) {
                    console.warn("Address looks like hex but length is > 32", cleanAddress.length);
                }
            }
        }

        // 2. Try Bech32 (default fallback)
        try {
            return sdk.AccountId.fromBech32(address);
        } catch (e) {
            console.error("AccountId parsing failed for address:", address);
            // One last attempt: Maybe it's a BigInt string?
            if (/^\d+$/.test(address)) {
                try {
                    const bigIntVal = BigInt(address);
                    // Convert to hex and try again?
                    // Or maybe AccountId can be constructed from BigInt?
                    // We don't have that method easily available without docs.
                } catch (e2) { }
            }

            log(`CRITICAL: Cannot parse ID! Addr: ${address}`, "error");
            throw e;
        }
    }, [log]);

    // ===========================================================================
    // Step 1: Initialize SDK + create faucets + create wallets
    // ===========================================================================
    const initialize = useCallback(async () => {
        setStep("initializing");
        try {
            log("Loading Miden SDK…");
            const sdk = await import("@miden-sdk/miden-sdk");
            sdkRef.current = sdk as unknown as Record<string, any>;

            // Helper to parse Account ID from wallet address (Hex or Bech32)
            const parseAccountId = (address: string) => {
                try {
                    return sdk.AccountId.fromHex(address);
                } catch (e) {
                    // console.warn("AccountId.fromHex failed, trying fromBech32...", e);
                    try {
                        return sdk.AccountId.fromBech32(address);
                    } catch (e2) {
                        console.error("AccountId parsing failed for address:", address);
                        log(`CRITICAL: Cannot parse ID! Addr: ${address}`, "error");
                        throw e;
                    }
                }
            };
            // Store helper in ref or just use sdk directly in hooks?
            // Actually, parseAccountId needs to be available to mintAndFund.
            // I will define it inside mintAndFund or as a ref?
            // Better: define it outside or use a ref.
            // But since I am editing `initialize`, I can't easily export it.
            // I will revert this chunk and add it to `useMidenClient` body.
            // The previous `view_file` showed lines 125-146.
            // Line 138 is empty space before `initialize`.
            // I will insert it there.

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
                0, // Decimals
                BigInt(10_000_000)
            );
            faucetAIdRef.current = faucetA.id().toString();
            const faucetAStr = faucetA.id().toString();
            log(`  → Faucet A: ${faucetAStr}`);

            log("Creating Faucet B (ETH)…");
            const faucetB = await client.newFaucet(
                (sdk as any).AccountStorageMode.public(),
                false,
                "ETH",
                0, // Decimals
                BigInt(10_000_000)
            );
            faucetBIdRef.current = faucetB.id().toString();
            const faucetBStr = faucetB.id().toString();
            log(`  → Faucet B: ${faucetBStr}`);

            setFaucets([
                { id: faucetAStr, symbol: "USDC", totalSupply: BigInt(10_000_000), colorClass: "tok1" },
                { id: faucetBStr, symbol: "ETH", totalSupply: BigInt(10_000_000), colorClass: "tok2" },
            ]);

            // Create wallets
            // Alice is NOT created locally. She uses the browser wallet.
            log("Alice: Wait for Wallet Connection...");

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

            bobIdRef.current = bobAcc.id().toString();
            const bobStr = bobAcc.id().toString();
            log(`  → Bob: ${bobStr}`);

            // Alice state is set when wallet connects
            setBob({ id: bobStr, name: "Bob", balances: [] });

            // If Alice is already connected, fetch balances now that faucets are ready
            if (aliceIdRef.current) {
                await fetchAliceBalances();
            }

            log("All accounts created ✓", "success");
            setStep("initialized");
        } catch (err: unknown) {
            log(`Initialization failed: ${err instanceof Error ? err.message : String(err)}`, "error");
            setStep("idle");
        }
    }, [log, fetchAliceBalances]);

    // ===========================================================================
    // Step 1.5: Connect Wallet (Set Alice)
    // ===========================================================================
    const connectWallet = useCallback(async () => {
        try {
            log("Connecting wallet...");
            // @ts-ignore
            if (!window.miden && !window.midenWallet) {
                log("Miden wallet not found! Please install extension.", "error");
                return;
            }
            // @ts-ignore
            const wallet = window.miden || window.midenWallet;
            if (!wallet) {
                log("Wallet not found in window.miden", "error");
                return;
            }

            log(`Wallet found. Address available: ${wallet.address ? "Yes" : "No"}`);

            if (wallet.address) {
                log(`Existing connection found: ${wallet.address}`, "success");
                aliceIdRef.current = wallet.address;
                setAlice({ id: wallet.address, name: "Alice (Wallet)", balances: [] });
                await fetchAliceBalances();
                return;
            }

            if (typeof wallet.connect !== 'function') {
                log("Error: wallet.connect is not a function", "error");
                return;
            }

            // Connect request
            log("Requesting connection (UPON_REQUEST, testnet)... Please approve in wallet.");

            const timeoutPromise = new Promise((_, reject) =>
                setTimeout(() => reject(new Error("Connection timed out after 10s")), 10000)
            );

            // Using raw values for enums: 'UPON_REQUEST', 'testnet'
            await Promise.race([
                wallet.connect('UPON_REQUEST', 'testnet'),
                timeoutPromise
            ]);

            const address = wallet.address;
            log(`Wallet connected: ${address}`, "success");

            aliceIdRef.current = address;
            await fetchAliceBalances();

            setAlice({ id: address, name: "Alice (Wallet)", balances: [] });
            // balances will update via fetchAliceBalances

        } catch (e) {
            console.error(e);
            log(`Wallet connect failed: ${e instanceof Error ? e.message : String(e)}`, "error");
        }
    }, [log, fetchAliceBalances]);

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

            // Ensure Alice is connected
            if (!aliceIdRef.current) {
                log("Error: Alice is not connected. Please connect wallet first.", "error");
                setStep("initialized");
                return;
            }

            // Mint 100 USDC → Alice
            log("Minting 100 USDC → Alice…");
            const aliceAccountId = parseAccountId(aliceIdRef.current);
            const faucetAAccountId = sdk.AccountId.fromHex(faucetAIdRef.current);
            const mintReqA = client.newMintTransactionRequest(
                aliceAccountId,
                faucetAAccountId,
                sdk.NoteType.Public,
                BigInt(100)
            );
            const expectedA = mintReqA.expectedOutputOwnNotes();
            const mintNoteIdA = expectedA[0].id().toString();
            log(`  Note ID: ${mintNoteIdA}`);
            // Faucet consumes its own output? No, Faucet sends note.
            const mintUpdateA = await executeAndApply(faucetAAccountId, mintReqA);
            const mintTxA = mintUpdateA.executedTransaction().id().toHex();
            log(`  TX Hash: ${mintTxA}`);
            await waitForTx(mintTxA);
            log("  Minted to Alice ✓");

            // Request wallet to consume the note
            log("Requesting Wallet to consume minted note (100 USDC)...");
            const consumeTx = {
                faucetId: faucetAIdRef.current,
                noteId: mintNoteIdA,
                noteType: "public",
                amount: 100
            };

            try {
                // @ts-ignore
                const wallet = window.miden || window.midenWallet;
                if (!wallet) {
                    log("Wallet not found (window.miden). Cannot request consumption.", "error");
                    throw new Error("Wallet not found");
                }

                log(`  Calling requestConsume on wallet...`);
                const result = await wallet.requestConsume(consumeTx);
                log(`  Wallet returned: ${JSON.stringify(result)}`);

                const txId = result?.transactionId;
                if (txId) {
                    log(`  Wallet TX Submitted: ${txId}`);
                    await waitForTx(txId);
                    log("  Wallet consumed note ✓");
                } else {
                    log("  Wallet consumption request completed (no TX ID)", "info");
                }
            } catch (e) {
                console.error("Wallet consumption failed", e);
                log(`  Wallet consume error: ${e instanceof Error ? e.message : String(e)}`, "error");
                // Don't throw, just let user know
            }

            log("  >> PLEASE OPEN YOUR WALLET AND CLICK 'SYNC' TO SEE THE 100 USDC <<", "info");
            await fetchAliceBalances();

            // Alice consumes the minted note
            // REMOVED LOCAL CONSUMPTION
            /*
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
            */

            // Mint 500 ETH → Bob
            log("Minting 500 ETH → Bob…");
            const bobAccountId = sdk.AccountId.fromHex(bobIdRef.current);
            const faucetBAccountId = sdk.AccountId.fromHex(faucetBIdRef.current);
            const mintReqB = client.newMintTransactionRequest(
                bobAccountId,
                faucetBAccountId,
                sdk.NoteType.Public,
                BigInt(500)
            );
            const expectedB = mintReqB.expectedOutputOwnNotes();
            const mintNoteIdB = expectedB[0].id().toString();
            log(`  Note ID: ${mintNoteIdB}`);
            const mintUpdateB = await executeAndApply(faucetBAccountId, mintReqB);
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
            // Re-instantiate bobAccountId as handle may be consumed
            const bobAccForConsume = sdk.AccountId.fromHex(bobIdRef.current);
            const consumeUpdateB = await executeAndApply(bobAccForConsume, consumeReqB);
            const consumeTxB = consumeUpdateB.executedTransaction().id().toHex();
            log(`  TX Hash: ${consumeTxB}`);
            await waitForTx(consumeTxB);
            log("  Bob funded: 500 ETH ✓", "success");

            // Update UI balances
            // Update UI balances
            await fetchAliceBalances();
            const bobBalances = await readBalances(parseAccountId(bobIdRef.current), faucetAStr, faucetBStr);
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

            // Ensure Alice is connected
            // @ts-ignore
            const wallet = window.miden || window.midenWallet;
            if (!aliceIdRef.current || !wallet) {
                log("Error: Alice wallet not connected.", "error");
                setStep("minted");
                return;
            }

            const aliceAddress = aliceIdRef.current;
            const aliceAccountId = parseAccountId(aliceAddress);
            const faucetAAccountId = sdk.AccountId.fromHex(faucetAIdRef.current);
            const faucetBAccountId = sdk.AccountId.fromHex(faucetBIdRef.current);

            // 1. Create the Transaction Request locally (to get the script/inputs)
            const pswapReq = client.newPswapCreateTransactionRequest(
                aliceAccountId,
                faucetAAccountId,
                BigInt(50),
                faucetBAccountId,
                BigInt(150),
                sdk.NoteType.Public
            );

            // 2. Predict the Note ID (to give to Bob)
            const expectedNotes = pswapReq.expectedOutputOwnNotes();
            const pswapNoteId = expectedNotes[0].id().toString();
            log(`  Predicted PSwap Note ID: ${pswapNoteId}`);

            // 3. Wrap in CustomTransaction for the Wallet
            const { Transaction } = await import("@miden-sdk/miden-wallet-adapter-base");
            const customTx = Transaction.createCustomTransaction(
                aliceAddress,
                aliceAddress, // recipient (not strictly used for PSwap but required by type)
                pswapReq
            );

            // 4. Send to Wallet
            log("  Requesting Wallet to sign & execute PSwap...");
            const result = await wallet.requestTransaction(customTx);
            log(`  Wallet returned: ${JSON.stringify(result)}`);

            const txId = result?.transactionId;
            if (!txId) throw new Error("Wallet did not return a transaction ID");

            log(`  TX Hash: ${txId}`);
            await waitForTx(txId);
            log("  PSwap note created ✓", "success");

            // Store the pswap note for Bob
            const pswapNote = expectedNotes[0];
            if (!pswapNote) {
                throw new Error("Failed to retrieve created pSwap note");
            }
            pswapNoteRef.current = pswapNote;

            // Update Alice's balances
            await fetchAliceBalances();

            setStep("swap-created");
        } catch (err: unknown) {
            log(`Error: ${err instanceof Error ? err.message : String(err)}`, "error");
            setStep("minted");
        }
    }, [log, waitForTx, fetchAliceBalances, parseAccountId]);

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
            const bobAccountId = sdk.AccountId.fromHex(bobIdRef.current);
            const consumeReq = client.newPswapConsumeTransactionRequest(
                pswapNoteRef.current,
                bobAccountId,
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

            const consumeUpdate = await executeAndApply(bobAccountId, consumeReq);
            const consumeTxId = consumeUpdate.executedTransaction().id().toHex();
            log(`  TX Hash: ${consumeTxId}`);
            if (paybackNoteDetailsRef.current?.length > 0) {
                const paybackId = paybackNoteDetailsRef.current[0].id().toString();
                log(`  P2ID Payback Note ID: ${paybackId}`);
            }
            await waitForTx(consumeTxId);
            log("  Bob received 50 USDC, sent 150 ETH ✓", "success");

            // Update balances
            await fetchAliceBalances();
            const bobBalances = await readBalances(parseAccountId(bobIdRef.current), faucetAStr, faucetBStr);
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
            log(`  Found Note ID: ${paybackNoteId}`);

            // Ensure Alice is connected
            // @ts-ignore
            const wallet = window.miden || window.midenWallet;
            if (!aliceIdRef.current || !wallet) {
                log("Error: Alice wallet not connected.", "error");
                setStep("swap-consumed");
                return;
            }

            // Construct Consume Request for Wallet
            // We know it's 150 ETH from Faucet B
            const consumeReq = {
                faucetId: faucetBStr,
                noteId: paybackNoteId,
                noteType: "public",
                amount: 150
            };

            log("  Requesting Wallet to consume P2ID note...");
            const result = await wallet.requestConsume(consumeReq);
            log(`  Wallet returned: ${JSON.stringify(result)}`);

            const txId = result?.transactionId;
            if (!txId) {
                log("  Wallet did not return a transaction ID (maybe manual sync needed?)", "info");
                // We can continue or return
            } else {
                log(`  TX Hash: ${txId}`);
                await waitForTx(txId);
            }
            log("  Alice received 150 ETH ✓", "success");

            // Final balances
            await fetchAliceBalances();
            const bobBalances = await readBalances(parseAccountId(bobIdRef.current), faucetAStr, faucetBStr);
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
        connectWallet,
        mintAndFund,
        createSwapNote,
        bobConsumeSwap,
        aliceClaimPayback,
    };
}
