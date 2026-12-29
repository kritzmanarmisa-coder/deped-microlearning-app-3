import React, { memo, useEffect, useMemo, useRef } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { colors, radii, spacing } from '../constants/theme';
import type { VideoProgressSnapshot } from './TrackedVideoPlayer';

type TrackedVideoPlayerProps = {
  uri: string;
  alreadyCompleted: boolean;
  initialHighestWatched?: number;
  onProgress: (snapshot: VideoProgressSnapshot) => void;
  onCompleted: (snapshot: VideoProgressSnapshot) => void;
};

const COMPLETION_PERCENTAGE = 95;
const SEEK_TOLERANCE_SECONDS = 2;

function getYouTubeId(uri: string) {
  const match = uri.match(/(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([A-Za-z0-9_-]{6,})/i);
  return match?.[1] ?? null;
}

function getVimeoId(uri: string) {
  const match = uri.match(/vimeo\.com\/(?:video\/)?(\d+)/i);
  return match?.[1] ?? null;
}

function buildEmbedHtml(
  kind: 'youtube' | 'vimeo',
  videoId: string,
  channelId: string,
  initialHighestWatched: number,
  alreadyCompleted: boolean,
) {
  const common = `
const channel='${channelId}';let maxWatched=${Math.max(0, initialHighestWatched)};let completed=${alreadyCompleted ? 'true' : 'false'};let completionSent=completed;
function send(payload){window.parent.postMessage(Object.assign({channel:channel},payload),'*');}
function report(current,duration,paused=false){
 if(!completed && current>maxWatched+${SEEK_TOLERANCE_SECONDS}) return false;
 if(current<=maxWatched+${SEEK_TOLERANCE_SECONDS}) maxWatched=Math.max(maxWatched,current);
 const percentage=duration>0?Math.min(100,(maxWatched/duration)*100):0;
 send({type:'progress',paused:paused,currentTime:current,duration:duration,highestWatched:maxWatched,percentage:percentage});
 if(!completionSent && percentage>=${COMPLETION_PERCENTAGE}){completed=true;completionSent=true;send({type:'completed',currentTime:current,duration:duration,highestWatched:maxWatched,percentage:percentage});}
 return true;
}`;

  if (kind === 'youtube') {
    return `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"/><style>html,body,#player{margin:0;width:100%;height:100%;background:#000;overflow:hidden}</style></head><body><div id="player"></div><script>${common}
let player;function onYouTubeIframeAPIReady(){player=new YT.Player('player',{videoId:'${videoId}',playerVars:{controls:1,playsinline:1,rel:0,modestbranding:1},events:{onStateChange:function(e){if(e.data===2)report(player.getCurrentTime(),player.getDuration(),true);},onReady:function(){if(maxWatched>0)player.seekTo(maxWatched,true);}}});setInterval(function(){if(!player||typeof player.getCurrentTime!=='function')return;const current=Number(player.getCurrentTime()||0),duration=Number(player.getDuration()||0);if(!report(current,duration)){player.seekTo(maxWatched,true);}},1000);}</script><script src="https://www.youtube.com/iframe_api"></script></body></html>`;
  }

  return `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"/><style>html,body,#player{margin:0;width:100%;height:100%;background:#000;overflow:hidden}</style></head><body><div id="player"></div><script src="https://player.vimeo.com/api/player.js"></script><script>${common}
const player=new Vimeo.Player('player',{id:'${videoId}',responsive:true});player.ready().then(function(){if(maxWatched>0)player.setCurrentTime(maxWatched).catch(function(){});});player.on('timeupdate',function(data){if(!report(Number(data.seconds||0),Number(data.duration||0))){player.setCurrentTime(maxWatched).catch(function(){});}});player.on('seeked',function(data){if(!completed&&Number(data.seconds||0)>maxWatched+${SEEK_TOLERANCE_SECONDS})player.setCurrentTime(maxWatched).catch(function(){});});</script></body></html>`;
}

function EmbeddedWebPlayerComponent(
  props: TrackedVideoPlayerProps & { kind: 'youtube' | 'vimeo'; videoId: string },
) {
  const channelId = useRef(`video-${Math.random().toString(36).slice(2)}`).current;
  const initialHighestRef = useRef(Math.max(0, props.initialHighestWatched || 0));
  const initialCompletedRef = useRef(props.alreadyCompleted);
  const onProgressRef = useRef(props.onProgress);
  const onCompletedRef = useRef(props.onCompleted);

  useEffect(() => {
    onProgressRef.current = props.onProgress;
    onCompletedRef.current = props.onCompleted;
  }, [props.onCompleted, props.onProgress]);

  const html = useMemo(
    () => buildEmbedHtml(
      props.kind,
      props.videoId,
      channelId,
      initialHighestRef.current,
      initialCompletedRef.current,
    ),
    [channelId, props.kind, props.videoId],
  );

  useEffect(() => {
    function receive(event: MessageEvent) {
      if (!event.data || event.data.channel !== channelId) return;
      const payload = event.data as VideoProgressSnapshot & { type: string };
      const snapshot = {
        paused: payload.paused,
        currentTime: Number(payload.currentTime || 0),
        duration: Number(payload.duration || 0),
        highestWatched: Number(payload.highestWatched || 0),
        percentage: Number(payload.percentage || 0),
      };
      if (payload.type === 'progress') onProgressRef.current(snapshot);
      if (payload.type === 'completed') onCompletedRef.current(snapshot);
    }

    window.addEventListener('message', receive);
    return () => window.removeEventListener('message', receive);
  }, [channelId]);

  return React.createElement('iframe', {
    allow: 'autoplay; fullscreen; picture-in-picture',
    allowFullScreen: true,
    srcDoc: html,
    style: {
      backgroundColor: '#000000',
      border: 0,
      borderRadius: 12,
      height: 330,
      width: '100%',
    },
    title: 'Tracked intervention video',
  });
}

const EmbeddedWebPlayer = memo(EmbeddedWebPlayerComponent);

function DirectWebPlayerComponent(props: TrackedVideoPlayerProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const initialHighestRef = useRef(Math.max(0, props.initialHighestWatched || 0));
  const highestWatchedRef = useRef(initialHighestRef.current);
  const completedRef = useRef(props.alreadyCompleted);
  const completionSentRef = useRef(props.alreadyCompleted);
  const lastReportedAtRef = useRef(0);
  const onProgressRef = useRef(props.onProgress);
  const onCompletedRef = useRef(props.onCompleted);

  useEffect(() => {
    onProgressRef.current = props.onProgress;
    onCompletedRef.current = props.onCompleted;
  }, [props.onCompleted, props.onProgress]);

  useEffect(() => {
    completedRef.current = props.alreadyCompleted;
    if (props.alreadyCompleted) completionSentRef.current = true;
  }, [props.alreadyCompleted]);

  function createSnapshot(video: HTMLVideoElement): VideoProgressSnapshot {
    const duration = Number.isFinite(video.duration) ? video.duration : 0;
    const currentTime = Number.isFinite(video.currentTime) ? video.currentTime : 0;
    const percentage = duration > 0
      ? Math.min(100, (highestWatchedRef.current / duration) * 100)
      : 0;

    return {
      currentTime,
      duration,
      highestWatched: highestWatchedRef.current,
      percentage,
    };
  }

  function emitProgress(video: HTMLVideoElement, force = false) {
    const now = Date.now();
    if (!force && now - lastReportedAtRef.current < 750) return;
    lastReportedAtRef.current = now;
    onProgressRef.current(createSnapshot(video));
  }

  function handleLoadedMetadata(event: React.SyntheticEvent<HTMLVideoElement>) {
    const video = event.currentTarget;
    videoRef.current = video;
    if (initialHighestRef.current > 0 && initialHighestRef.current < video.duration) {
      video.currentTime = initialHighestRef.current;
    }
    emitProgress(video, true);
  }

  function handleSeeking(event: React.SyntheticEvent<HTMLVideoElement>) {
    const video = event.currentTarget;
    if (!completedRef.current && video.currentTime > highestWatchedRef.current + SEEK_TOLERANCE_SECONDS) {
      video.currentTime = highestWatchedRef.current;
    }
  }

  function handleTimeUpdate(event: React.SyntheticEvent<HTMLVideoElement>) {
    const video = event.currentTarget;
    const current = Number.isFinite(video.currentTime) ? video.currentTime : 0;

    if (!completedRef.current && current > highestWatchedRef.current + SEEK_TOLERANCE_SECONDS) {
      video.currentTime = highestWatchedRef.current;
      return;
    }

    highestWatchedRef.current = Math.max(highestWatchedRef.current, current);
    const snapshot = createSnapshot(video);
    emitProgress(video);

    if (!completionSentRef.current && snapshot.percentage >= COMPLETION_PERCENTAGE) {
      completedRef.current = true;
      completionSentRef.current = true;
      onCompletedRef.current(snapshot);
    }
  }

  function handleEnded(event: React.SyntheticEvent<HTMLVideoElement>) {
    const video = event.currentTarget;
    highestWatchedRef.current = Math.max(highestWatchedRef.current, video.duration || video.currentTime);
    const snapshot = createSnapshot(video);
    emitProgress(video, true);
    if (!completionSentRef.current) {
      completedRef.current = true;
      completionSentRef.current = true;
      onCompletedRef.current({ ...snapshot, percentage: 100 });
    }
  }

  return React.createElement('video', {
    controls: true,
    controlsList: props.alreadyCompleted ? undefined : 'nodownload',
    onEnded: handleEnded,
    onPause: (e: React.SyntheticEvent<HTMLVideoElement>) => {
      handleTimeUpdate(e);
      onProgressRef.current({...createSnapshot(e.currentTarget),paused:true});
    },
    onLoadedMetadata: handleLoadedMetadata,
    onSeeking: handleSeeking,
    onTimeUpdate: handleTimeUpdate,
    playsInline: true,
    preload: 'metadata',
    ref: videoRef,
    src: props.uri,
    style: {
      backgroundColor: '#000000',
      borderRadius: 12,
      height: 330,
      objectFit: 'contain',
      width: '100%',
    },
  });
}

const DirectWebPlayer = memo(DirectWebPlayerComponent);

function TrackedVideoPlayerComponent(props: TrackedVideoPlayerProps) {
  const youtubeId = useMemo(() => getYouTubeId(props.uri), [props.uri]);
  const vimeoId = useMemo(() => getVimeoId(props.uri), [props.uri]);

  if (!props.uri) {
    return (
      <View style={styles.unavailable}>
        <Text style={styles.unavailableTitle}>Video unavailable</Text>
        <Text style={styles.unavailableText}>The teacher has not attached a valid lesson video.</Text>
      </View>
    );
  }

  if (youtubeId) return <EmbeddedWebPlayer {...props} kind="youtube" videoId={youtubeId} />;
  if (vimeoId) return <EmbeddedWebPlayer {...props} kind="vimeo" videoId={vimeoId} />;
  return <DirectWebPlayer {...props} />;
}

export const TrackedVideoPlayer = memo(TrackedVideoPlayerComponent);

const styles = StyleSheet.create({
  unavailable: {
    alignItems: 'center',
    backgroundColor: colors.surfaceSoft,
    borderRadius: radii.md,
    justifyContent: 'center',
    minHeight: 220,
    padding: spacing.xl,
  },
  unavailableTitle: {
    color: colors.text,
    fontSize: 17,
    fontWeight: '900',
  },
  unavailableText: {
    color: colors.muted,
    fontSize: 14,
    lineHeight: 20,
    marginTop: spacing.sm,
    textAlign: 'center',
  },
});
