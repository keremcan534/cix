// Test-only React root with no screen behind it (tests/verify-reads.test.ts, tests/room-list-reads.test.ts): components
// that draw nothing run under Node with their state, context and effects as on a phone (a concurrent root, like React
// Native's), so a test can count what a hook reads and how often. react-dom/server (tests/live-account.test.ts) runs no
// effect. react-reconciler comes with @shopify/react-native-skia (its own renderer); this is the smallest host it takes:
// no views, so a component under test returns null.
import { createContext } from 'react';
import Reconciler from 'react-reconciler';
import constants from 'react-reconciler/constants.js';

const { ConcurrentRoot, DefaultEventPriority } = constants;
let priority = DefaultEventPriority;
const none = () => null;
const nothing = () => {};

const renderer = Reconciler({
  rendererPackageName: 'similar-club-tests',
  rendererVersion: '0',
  extraDevToolsConfig: null,
  supportsMutation: true,
  supportsPersistence: false,
  supportsHydration: false,
  supportsMicrotasks: true,
  isPrimaryRenderer: true,
  warnsIfNotActing: false,
  noTimeout: -1,
  scheduleTimeout: setTimeout,
  cancelTimeout: clearTimeout,
  scheduleMicrotask: queueMicrotask,
  getRootHostContext: () => ({}),
  getChildHostContext: (context) => context,
  getPublicInstance: (instance) => instance,
  createInstance: () => ({}),
  createTextInstance: () => ({}),
  appendInitialChild: nothing,
  appendChild: nothing,
  appendChildToContainer: nothing,
  insertBefore: nothing,
  insertInContainerBefore: nothing,
  removeChild: nothing,
  removeChildFromContainer: nothing,
  finalizeInitialChildren: () => false,
  shouldSetTextContent: () => false,
  resetTextContent: nothing,
  commitMount: nothing,
  commitUpdate: nothing,
  commitTextUpdate: nothing,
  hideInstance: nothing,
  unhideInstance: nothing,
  hideTextInstance: nothing,
  unhideTextInstance: nothing,
  clearContainer: nothing,
  prepareForCommit: none,
  resetAfterCommit: nothing,
  preparePortalMount: nothing,
  detachDeletedInstance: nothing,
  getInstanceFromNode: none,
  getInstanceFromScope: none,
  prepareScopeUpdate: nothing,
  beforeActiveInstanceBlur: nothing,
  afterActiveInstanceBlur: nothing,
  getCurrentUpdatePriority: () => priority,
  setCurrentUpdatePriority: (p) => {
    priority = p;
  },
  resolveUpdatePriority: () => priority || DefaultEventPriority,
  resolveEventType: none,
  resolveEventTimeStamp: () => -1.1,
  shouldAttemptEagerTransition: () => false,
  requestPostPaintCallback: nothing,
  maySuspendCommit: () => false,
  preloadInstance: () => true,
  startSuspendingCommit: nothing,
  suspendInstance: nothing,
  waitForCommitToBeReady: none,
  NotPendingTransition: null,
  HostTransitionContext: createContext(null),
  resetFormInstance: nothing,
  bindToConsole: (method, args) => console[method].bind(console, ...args),
});

// A component that throws fails the test that mounted it (thrown outside React, which has already let go of it).
const fail = (e) => queueMicrotask(() => {
  throw e;
});

/** Mounts `element` on a root of its own; `update` puts another element in its place, `unmount` takes it away. */
export function mount(element) {
  const root = renderer.createContainer({}, ConcurrentRoot, null, false, null, '', fail, console.error, console.error, null);
  renderer.updateContainer(element, root, null, null);
  return {
    update: (next) => renderer.updateContainer(next, root, null, null),
    unmount: () => renderer.updateContainer(null, root, null, null),
  };
}
