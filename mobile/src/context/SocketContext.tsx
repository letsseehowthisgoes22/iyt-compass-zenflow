/**
 * SocketContext provides a managed Socket.io connection to the component tree.
 *
 * - Connects when the user is authenticated
 * - Disconnects on logout
 * - Exposes connection status and the socket instance
 */
import {
  createContext,
  useContext,
  useEffect,
  useState,
  useRef,
  useCallback,
  ReactNode,
} from 'react';
import { AppState, AppStateStatus } from 'react-native';
import { Socket } from 'socket.io-client';
import { useAuth } from './AuthContext';
import {
  getSocket,
  disconnectSocket,
  getCurrentSocket,
} from '../services/socketService';

export type ConnectionStatus = 'disconnected' | 'connecting' | 'connected';

interface SocketContextType {
  socket: Socket | null;
  status: ConnectionStatus;
  /** Force reconnect (e.g. after a network change) */
  reconnect: () => void;
}

const SocketContext = createContext<SocketContextType>({
  socket: null,
  status: 'disconnected',
  reconnect: () => {},
});

export function SocketProvider({ children }: { children: ReactNode }) {
  const { token } = useAuth();
  const [socket, setSocket] = useState<Socket | null>(null);
  const [status, setStatus] = useState<ConnectionStatus>('disconnected');
  const connectingRef = useRef(false);

  const connect = useCallback(async () => {
    if (!token || connectingRef.current) return;
    connectingRef.current = true;
    setStatus('connecting');

    try {
      const sock = await getSocket();

      const handleConnect = () => setStatus('connected');
      const handleDisconnect = () => setStatus('disconnected');
      const handleConnectError = () => setStatus('disconnected');
      const handleReconnectAttempt = () => setStatus('connecting');

      // Clean up previous listeners to avoid duplicates
      sock.off('connect', handleConnect);
      sock.off('disconnect', handleDisconnect);
      sock.off('connect_error', handleConnectError);
      sock.io.off('reconnect_attempt', handleReconnectAttempt);

      sock.on('connect', handleConnect);
      sock.on('disconnect', handleDisconnect);
      sock.on('connect_error', handleConnectError);
      sock.io.on('reconnect_attempt', handleReconnectAttempt);

      setSocket(sock);
      if (sock.connected) {
        setStatus('connected');
      }
    } catch {
      setStatus('disconnected');
    } finally {
      connectingRef.current = false;
    }
  }, [token]);

  const disconnect = useCallback(() => {
    disconnectSocket();
    setSocket(null);
    setStatus('disconnected');
  }, []);

  const reconnect = useCallback(() => {
    disconnect();
    connect();
  }, [disconnect, connect]);

  // Connect when token becomes available, disconnect when removed
  useEffect(() => {
    if (token) {
      connect();
    } else {
      disconnect();
    }
    return () => {
      // Don't disconnect on unmount if token is still valid — the socket should
      // persist across navigations. Only disconnect explicitly on logout.
    };
  }, [token, connect, disconnect]);

  // Reconnect when the app returns to the foreground
  useEffect(() => {
    const handleAppState = (state: AppStateStatus) => {
      if (state === 'active' && token) {
        const current = getCurrentSocket();
        if (!current?.connected) {
          reconnect();
        }
      }
    };
    const sub = AppState.addEventListener('change', handleAppState);
    return () => sub.remove();
  }, [token, reconnect]);

  return (
    <SocketContext.Provider value={{ socket, status, reconnect }}>
      {children}
    </SocketContext.Provider>
  );
}

export function useSocket(): SocketContextType {
  return useContext(SocketContext);
}
