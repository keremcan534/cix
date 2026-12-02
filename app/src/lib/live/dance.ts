// Live mode (lib/live): Dans Pisti's songs (server/api/dance.mjs), for the owner, the room's admins and its DJs. The
// floor opens with lib/live/music's `dance` action and lives in the room metadata (lib/live/room-bus `dance`).
import * as api from '@/lib/api';
import { parseDanceMenu } from '@/lib/dance-core';

export const danceMenu = () => api.apiRequest<unknown>('GET', '/api/dance').then(parseDanceMenu);
