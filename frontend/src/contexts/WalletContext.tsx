import { createContext, useContext, ReactNode, useState, useEffect, useCallback } from 'react';
import { createAppKit, useAppKit } from '@reown/appkit/react';
import { WagmiAdapter } from '@reown/appkit-adapter-wagmi';
import { base, baseSepolia } from '@reown/appkit/networks';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { WagmiProvider, useAccount, useDisconnect, useSignMessage } from 'wagmi';
import { UserState } from '../types';
import api from '../services/api';

const projectId = import.meta.env.VITE_REOWN_PROJECT_ID || '';
const queryClient = new QueryClient();

// Wagmi adapter configuration
const wagmiAdapter = new WagmiAdapter({
  networks: [base, baseSepolia],
  projectId,
});

// Create AppKit instance
createAppKit({
  adapters: [wagmiAdapter],
  networks: [base, baseSepolia],
  projectId,
  metadata: {
    name: 'sourceguild.xyz',
    description: 'Web3 Open Source Bounty Platform - Earn crypto by contributing to open source',
    url: 'https://sourceguild.xyz',
    icons: ['https://sourceguild.xyz/icon.png'],
  },
  features: {
    analytics: true,
    swaps: false,
    onramp: false,
    send: false,
    history: false,
  },
  // Match the Guild Ledger palette (see index.css) in the connect button and modal.
  themeMode: 'dark',
  themeVariables: {
    '--w3m-accent': '#e2b04a',
    '--w3m-color-mix': '#151310',
    '--w3m-color-mix-strength': 40,
    '--w3m-font-family': '"Instrument Sans", system-ui, sans-serif',
    '--w3m-border-radius-master': '2px',
  },
});

interface WalletContextValue {
  // Legacy API (for backwards compatibility)
  address: string | undefined;
  isConnected: boolean;
  disconnect: () => void;
  signMessage: (message: string) => Promise<string>;
  // New API (expected by Dashboard, PostBounty, etc.)
  user: UserState;
  connectWallet: () => void;
  isConnecting: boolean;
  // Auth
  isAuthenticated: boolean;
  authenticate: () => Promise<boolean>;
  authError: string | null;
}

const WalletContext = createContext<WalletContextValue | undefined>(undefined);

function WalletInner({ children }: { children: ReactNode }) {
  const { address, isConnected, isConnecting: accountConnecting } = useAccount();
  const { disconnect: wagmiDisconnect } = useDisconnect();
  const { signMessageAsync } = useSignMessage();
  const { open } = useAppKit();
  const [isConnecting, setIsConnecting] = useState(false);
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [userProfile, setUserProfile] = useState<any>(null);

  // Check if we have a stored token on mount
  useEffect(() => {
    const token = localStorage.getItem('auth_token');
    const storedAddress = localStorage.getItem('auth_address');
    if (token && storedAddress && address && storedAddress.toLowerCase() === address.toLowerCase()) {
      setIsAuthenticated(true);
      // Fetch profile if we have a token
      api.auth.getProfile().then(res => setUserProfile(res.data)).catch(() => {
        setIsAuthenticated(false);
        localStorage.removeItem('auth_token');
        localStorage.removeItem('auth_address');
        setUserProfile(null);
      });
    } else if (address && storedAddress && storedAddress.toLowerCase() !== address.toLowerCase()) {
      // Different wallet connected, clear old auth
      localStorage.removeItem('auth_token');
      localStorage.removeItem('auth_address');
      setIsAuthenticated(false);
      setUserProfile(null);
    }
  }, [address]);

  const signMessage = async (message: string): Promise<string> => {
    const signature = await signMessageAsync({ message });
    return signature;
  };

  const connectWallet = async () => {
    setIsConnecting(true);
    try {
      await open();
    } finally {
      // Reset after a brief delay to handle modal close
      setTimeout(() => setIsConnecting(false), 500);
    }
  };

  const disconnect = () => {
    localStorage.removeItem('auth_token');
    localStorage.removeItem('auth_address');
    setIsAuthenticated(false);
    setUserProfile(null);
    wagmiDisconnect();
  };

  // Authenticate with backend using wallet signature
  const authenticate = useCallback(async (): Promise<boolean> => {
    if (!address) {
      setAuthError('Wallet not connected');
      return false;
    }

    // Check if we have a stored token for this address
    const token = localStorage.getItem('auth_token');
    const storedAddress = localStorage.getItem('auth_address');
    if (token && storedAddress?.toLowerCase() === address.toLowerCase()) {
      // Validate the token is still valid by calling the profile endpoint
      try {
        const profileRes = await api.auth.getProfile();
        setUserProfile(profileRes.data);
        setIsAuthenticated(true);
        return true;
      } catch (err: any) {
        // Token is invalid or expired, clear it and re-authenticate
        localStorage.removeItem('auth_token');
        localStorage.removeItem('auth_address');
        setUserProfile(null);
      }
    }

    try {
      setAuthError(null);

      // Step 1: Get nonce from backend
      const nonceResponse = await api.auth.requestNonce(address);
      const { nonce, message } = nonceResponse.data;

      // Step 2: Sign the message
      const signature = await signMessageAsync({ message });

      // Step 3: Verify with backend and get JWT
      const verifyResponse = await api.auth.verifyWallet(address, signature, message);
      const { accessToken } = verifyResponse.data;

      if (!accessToken) {
        throw new Error('No accessToken received from backend');
      }

      // Step 4: Store token
      localStorage.setItem('auth_token', accessToken);
      localStorage.setItem('auth_address', address);

      // Verify storage worked
      const storedToken = localStorage.getItem('auth_token');

      // Fetch and set user profile after successful authentication
      const profileRes = await api.auth.getProfile();
      setUserProfile(profileRes.data);

      setIsAuthenticated(true);

      return true;
    } catch (err: any) {
      console.error('[Auth] Authentication failed:', err);
      console.error('[Auth] Error details:', err.response?.data);
      setAuthError(err.message || 'Authentication failed');
      setUserProfile(null); // Clear profile on auth failure
      return false;
    }
  }, [address, signMessageAsync]);

  // Build user state object for compatibility with Dashboard/PostBounty
  const user: UserState = {
    isConnected,
    address: address || null,
    balance: '0',
    user: userProfile || undefined,
  };

  const value: WalletContextValue = {
    address,
    isConnected,
    disconnect,
    signMessage,
    user,
    connectWallet,
    isConnecting: isConnecting || accountConnecting,
    isAuthenticated,
    authenticate,
    authError,
  };

  return <WalletContext.Provider value={value}>{children}</WalletContext.Provider>;
}

export function WalletProvider({ children }: { children: ReactNode }) {
  return (
    <WagmiProvider config={wagmiAdapter.wagmiConfig}>
      <QueryClientProvider client={queryClient}>
        <WalletInner>{children}</WalletInner>
      </QueryClientProvider>
    </WagmiProvider>
  );
}

export function useWallet() {
  const context = useContext(WalletContext);
  if (!context) {
    throw new Error('useWallet must be used within WalletProvider');
  }
  return context;
}

// Export wagmi config for use with contract interactions
export const wagmiConfig = wagmiAdapter.wagmiConfig;