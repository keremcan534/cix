// How rooms and calls connect to the voice server: one connection for what I send and one for what I hear, LiveKit's
// older way, never its newer single connection for both.
//
// On a single connection the Android WebRTC library ends the whole app when a voice goes away (peer_connection.cc:440,
// "unexpected stream", livekit/libwebrtc#291; Play vitals 17-19 Dec 2026: 7 people, 11 crashes), and a voice the server
// puts on a section made earlier is never heard (livekit/client-sdk-js#2194). The server keeps that way shut as well
// (server/infra/Caddyfile), for the app versions already on phones; asking for two here also saves their failed first
// try. Change it only with a @livekit/react-native-webrtc that has the fix (docs/DENETIM.md).
export const TWO_CONNECTIONS = { singlePeerConnection: false } as const;
