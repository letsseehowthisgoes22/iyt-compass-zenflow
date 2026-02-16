/**
 * Admin chat monitoring tab — lists all active trip chats.
 * Tapping a trip navigates to its chat screen.
 */
import { useRouter } from 'expo-router';
import AdminChatMonitor from '../../src/components/AdminChatMonitor';

export default function ChatsTab() {
  const router = useRouter();

  return (
    <AdminChatMonitor
      onSelectTrip={(tripId) => {
        router.push({
          pathname: '/(app)/trips/chat',
          params: { tripId: String(tripId) },
        });
      }}
    />
  );
}
