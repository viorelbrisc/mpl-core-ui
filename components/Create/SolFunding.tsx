import { useEffect, useState } from 'react';
import { Alert, Anchor, Button, CopyButton, Group, NativeSelect, Stack, Text } from '@mantine/core';
import { useConnection, useWallet } from '@solana/wallet-adapter-react';
import { useQuery } from '@tanstack/react-query';
import { useEnv } from '../../providers/useEnv';
import { reviewPath, SolPreview, sources } from '../../lib/solFunding';

const mainnetGenesis = '5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d';

function FundingExample() {
  const [network, setNetwork] = useState<string>(sources[0].network);
  const [preview, setPreview] = useState<SolPreview>();
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState('');
  const source = sources.find((item) => item.network === network);

  useEffect(() => {
    if (!preview) return undefined;
    const id = setTimeout(() => {
      setPreview(undefined);
      setMessage('Estimate expired. Check again for a new rate.');
    }, preview.expiresAt - Date.now());
    return () => clearTimeout(id);
  }, [preview]);

  async function check() {
    setPending(true);
    setMessage('');
    setPreview(undefined);
    try {
      const result = await fetch(`/api/sol-funding?from=${network}`, { cache: 'no-store' });
      const data: SolPreview = await result.json();
      if (
        !result.ok ||
        !Number.isSafeInteger(data?.expiresAt) ||
        data.expiresAt <= Date.now() ||
        data.expiresAt > Date.now() + 60000
      ) {
        throw new Error();
      }
      setPreview(data);
    } catch {
      setMessage('No reliable estimate available. You can still send SOL directly.');
    } finally {
      setPending(false);
    }
  }

  return (
    <details>
      <summary style={{ cursor: 'pointer' }}>Preview a bridge from USDC</summary>
      <Stack gap="xs" mt="xs">
        <Text size="sm">
          Example for 25 USDC via deBridge. This route includes a 0.40% Bitpont fee. Source fees and
          gas can exceed a small mint cost.
        </Text>
        <Group align="end" gap="xs">
          <NativeSelect
            label="USDC network"
            size="xs"
            data={sources.map((s) => ({ value: s.network, label: s.label }))}
            value={network}
            disabled={pending}
            onChange={(e) => {
              setNetwork(e.currentTarget.value);
              setPreview(undefined);
              setMessage('');
            }}
          />
          <Button size="xs" variant="light" type="button" onClick={check} loading={pending}>
            Check rate
          </Button>
        </Group>
        <div aria-live="polite">
          {message}
          {source && preview && (
            <>
              <Text size="sm">
                Estimated minimum {preview.minimum} SOL. Includes a 0.10 USDC fee. Additional cost
                on {source.label} is {preview.extra} plus gas.
              </Text>
              <Text size="sm">
                Bitpont may show other routes with different fees. Enter your amount and verify the
                fee payer as the recipient before signing.
              </Text>
              <Anchor
                href={`https://www.bitpont.com${reviewPath(source)}`}
                target="_blank"
                rel="noopener noreferrer"
                onClick={(event) => {
                  if (Date.now() >= preview.expiresAt) event.preventDefault();
                }}
              >
                Compare on Bitpont (new tab)
              </Anchor>
            </>
          )}
        </div>
      </Stack>
    </details>
  );
}

export function SolFunding({ payer }: { payer: string }) {
  const { publicKey, connected } = useWallet();
  const { connection } = useConnection();
  const env = useEnv();
  const eligible = connected && env === 'mainnet' && publicKey?.toBase58() === payer;
  const balance = useQuery({
    queryKey: ['empty-sol-payer', connection.rpcEndpoint, payer],
    enabled: eligible,
    retry: false,
    refetchOnWindowFocus: false,
    queryFn: async () => {
      if (!publicKey || (await connection.getBalance(publicKey)) !== 0) return false;
      // A custom RPC may point to a different cluster even when the UI says mainnet.
      return (await connection.getGenesisHash()) === mainnetGenesis;
    },
  });
  if (!eligible || !balance.data || balance.isError) return null;
  return (
    <Alert color="yellow" title="Your connected wallet has no SOL">
      <Stack gap="xs">
        <Text size="sm">
          Creating an asset requires SOL on Solana mainnet. Fund the fee payer below, even if you
          set a different asset owner.
        </Text>
        <Text ff="monospace" size="sm" style={{ overflowWrap: 'anywhere' }}>
          {payer}
        </Text>
        <Group gap="xs">
          <CopyButton value={payer}>
            {({ copied, copy }) => (
              <Button type="button" size="xs" variant="default" onClick={copy}>
                {copied ? 'Copied' : 'Copy fee payer'}
              </Button>
            )}
          </CopyButton>
          <Button
            type="button"
            size="xs"
            variant="subtle"
            loading={balance.isFetching}
            onClick={() => balance.refetch()}
          >
            Refresh balance
          </Button>
        </Group>
        {!balance.isFetching && <FundingExample key={payer} />}
      </Stack>
    </Alert>
  );
}
