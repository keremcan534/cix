// The name a room shows for someone in its voice connection. The connection's own name (LiveKit's participant name)
// can be changed at will by a modified app, and never passes the server's name rules (length, contact details), so it
// only stands in until this phone knows a name: the server's (a list, their profile, their room look: lib/live/looks,
// which also brings a rename made on the server) or the first one seen. A later change of the connection's name is
// never taken.
import { serverUserKnown, userById } from '@/data/mock';

/** What userById makes up for a real account nobody has named yet. */
const UNNAMED = 'Üye';

/** Whether this phone already has a name for the account (`id`: their server id). */
export const nameKnown = (id: string) => serverUserKnown(id) && userById(id).name !== UNNAMED;

/** The name to show for a voice peer: the one known for them, else the connection's as a stand-in. */
export const peerName = (id: string, liveName: string) => (nameKnown(id) ? userById(id).name : liveName || UNNAMED);
