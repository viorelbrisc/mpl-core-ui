import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '../../test-utils';
import { SolFunding } from './SolFunding';

const payer = 'example-payer';
const mockWallet = { connected: true, publicKey: { toBase58: () => payer } };
const mockConnection = {
  rpcEndpoint: 'https://localhost',
  getBalance: jest.fn(),
  getGenesisHash: jest.fn(),
};
let mockEnv = 'mainnet';
jest.mock('@solana/wallet-adapter-react', () => ({
  useWallet: () => mockWallet,
  useConnection: () => ({ connection: mockConnection }),
}));
jest.mock('../../providers/useEnv', () => ({ useEnv: () => mockEnv }));

const originalFetch = global.fetch;
beforeEach(() => {
  jest.clearAllMocks();
  mockEnv = 'mainnet';
  mockWallet.connected = true;
  mockConnection.getBalance.mockResolvedValue(0);
  mockConnection.getGenesisHash.mockResolvedValue('5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d');
  global.fetch = jest.fn().mockResolvedValue({
    ok: true,
    json: async () => ({ minimum: '0.405', extra: '0.001 ETH', expiresAt: Date.now() + 20000 }),
  });
});
afterEach(() => {
  global.fetch = originalFetch;
  jest.useRealTimers();
});

function mount(address = payer) {
  const client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
  const view = (key: string) => (
    <QueryClientProvider client={client}>
      <SolFunding payer={key} />
    </QueryClientProvider>
  );
  const { rerender } = render(view(address));
  return { client, switchTo: (key: string) => rerender(view(key)) };
}

it.each(['devnet', 'eclipse-mainnet', 'sonic-mainnet', 'localhost'])('does not query %s', (env) => {
  mockEnv = env;
  mount();
  expect(mockConnection.getBalance).not.toHaveBeenCalled();
});
it('does not offer to fund an unrelated payer', () => {
  mount('asset-owner');
  expect(mockConnection.getBalance).not.toHaveBeenCalled();
});
it.each(['funded', 'wrong cluster', 'failed'])('hides funding when %s', async (condition) => {
  if (condition === 'funded') mockConnection.getBalance.mockResolvedValue(1);
  if (condition === 'wrong cluster') mockConnection.getGenesisHash.mockResolvedValue('other');
  if (condition === 'failed') mockConnection.getBalance.mockRejectedValue(new Error('RPC'));
  const { client } = mount();
  await waitFor(() => expect(client.isFetching()).toBe(0));
  expect(screen.queryByText('Copy fee payer')).not.toBeInTheDocument();
  expect(global.fetch).not.toHaveBeenCalled();
});
it('identifies the payer and rechecks without requesting a quote', async () => {
  mount();
  expect(await screen.findByText(payer)).toBeInTheDocument();
  mockConnection.getBalance.mockResolvedValue(10000);
  fireEvent.click(screen.getByText('Refresh balance'));
  await waitFor(() => expect(screen.queryByText(payer)).not.toBeInTheDocument());
  expect(global.fetch).not.toHaveBeenCalled();
});
async function preview() {
  fireEvent.click(await screen.findByText(/Preview a bridge/));
  fireEvent.click(screen.getByText('Check rate'));
  await screen.findByText(/0.10 USDC fee|No reliable/);
}
it('shows both fees and drops the market when source or wallet changes', async () => {
  const { switchTo } = mount();
  await preview();
  expect(screen.getByText(/via deBridge/)).toHaveTextContent('0.40% Bitpont fee');
  expect(screen.getByText(/other routes with different fees/)).toBeInTheDocument();
  const link = await screen.findByRole('link');
  expect(link).toHaveAttribute('href', 'https://www.bitpont.com/bridge/base/usdc/solana/sol/');
  expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  expect(screen.getByText(/0.10 USDC fee/)).toHaveTextContent('0.001 ETH');
  expect(global.fetch).toHaveBeenCalledWith('/api/sol-funding?from=base', { cache: 'no-store' });
  fireEvent.change(screen.getByLabelText('USDC network'), { target: { value: 'arbitrum' } });
  expect(screen.queryByRole('link')).toBeNull();
  switchTo('other-wallet');
  expect(screen.queryByText(payer)).not.toBeInTheDocument();
});
it('removes expired quotes', async () => {
  jest.useFakeTimers();
  mount();
  await preview();
  await screen.findByRole('link');
  act(() => {
    jest.advanceTimersByTime(21000);
  });
  expect(screen.queryByRole('link')).toBeNull();
  expect(screen.getByText(/expired/)).toBeInTheDocument();
});
it('keeps direct funding available after a quote failure', async () => {
  (global.fetch as jest.Mock).mockRejectedValue(new Error('timeout'));
  mount();
  await preview();
  expect(await screen.findByText(/No reliable/)).toBeInTheDocument();
  expect(screen.getByText('Copy fee payer')).toBeInTheDocument();
  expect(screen.queryByRole('link')).toBeNull();
});
