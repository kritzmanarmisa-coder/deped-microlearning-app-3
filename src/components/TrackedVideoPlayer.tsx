import { useEffect, useMemo, useRef } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { VideoView, useVideoPlayer } from 'expo-video';
import { WebView } from 'react-native-webview';
import { colors, radii, spacing } from '../constants/theme';

export type VideoProgressSnapshot = {
  currentTime: number;
  duration: number;
  highestWatched: number;
  percentage: number;
};

type TrackedVideoPlayerProps = {
  uri: string;
  alreadyCompleted: boolean;
  initialHighestWatched?: number;
  onProgress: (snapshot: VideoProgressSnapshot) => void;
  onCompleted: (snapshot: VideoProgressSnapshot) => void;
};

const COMPLETION_PERCENTAGE = 95;
const SEEK_TOLERANCE_SECONDS = 3;

function getYouTubeId(uri: string) {
  const match = uri.match(/(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([A-Za-z0-9_-]{6,})/i);
  return match?.[1] ?? null;
}

function getVimeoId(uri: string) {
  const match = uri.match(/vimeo\.com\/(?:video\/)?(\d+)/i);
  return match?.[1] ?? null;
}

function buildYouTubeHtml(videoId: string, initialHighestWatched: number, alreadyCompleted: boolean) {
  return `<!doctype html>
<html><head><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no" />
<style>html,body,#player{margin:0;width:100%;height:100%;background:#000;overflow:hidden}</style></head>
<body><div id="player"></div><script>
const initialMax=${Math.max(0, initialHighestWatched)};
let maxWatched=initialMax;
let completed=${alreadyCompleted ? 'true' : 'false'};
let completionSent=completed;
let player;
function send(payload){window.ReactNativeWebView.postMessage(JSON.stringify(payload));}
function onYouTubeIframeAPIReady(){
  player=new YT.Player('player',{
    videoId:'${videoId}',
    playerVars:{controls:1,playsinline:1,rel:0,modestbranding:1,disablekb:0},
    events:{onReady:function(){if(initialMax>0){player.seekTo(initialMax,true);}},onStateChange:function(){}}
  });
  setInterval(function(){
    if(!player || typeof player.getCurrentTime!=='function') return;
    const current=Number(player.getCurrentTime()||0);
    const duration=Number(player.getDuration()||0);
    if(!completed && current>maxWatched+${SEEK_TOLERANCE_SECONDS}){
      player.seekTo(maxWatched,true);
      send({type:'seekBlocked',currentTime:maxWatched,duration:duration,highestWatched:maxWatched});
      return;
    }
    if(current<=maxWatched+${SEEK_TOLERANCE_SECONDS}) maxWatched=Math.max(maxWatched,current);
    const percentage=duration>0?Math.min(100,(maxWatched/duration)*100):0;
    send({type:'progress',currentTime:current,duration:duration,highestWatched:maxWatched,percentage:percentage});
    if(!completionSent && percentage>=${COMPLETION_PERCENTAGE}){
      completed=true;completionSent=true;
      send({type:'completed',currentTime:current,duration:duration,highestWatched:maxWatched,percentage:percentage});
    }
  },1000);
}
</script><script src="https://www.youtube.com/iframe_api"></script></body></html>`;
}

function buildVimeoHtml(videoId: string, initialHighestWatched: number, alreadyCompleted: boolean) {
  return `<!doctype html>
<html><head><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no" />
<style>html,body,#player{margin:0;width:100%;height:100%;background:#000;overflow:hidden}</style></head>
<body><div id="player"></div><script src="https://player.vimeo.com/api/player.js"></script><script>
const initialMax=${Math.max(0, initialHighestWatched)};
let maxWatched=initialMax;
let completed=${alreadyCompleted ? 'true' : 'false'};
let completionSent=completed;
const player=new Vimeo.Player('player',{id:'${videoId}',responsive:true});
function send(payload){window.ReactNativeWebView.postMessage(JSON.stringify(payload));}
player.ready().then(function(){if(initialMax>0){player.setCurrentTime(initialMax).catch(function(){});}});
player.on('timeupdate',function(data){
  const current=Number(data.seconds||0);const duration=Number(data.duration||0);
  if(!completed && current>maxWatched+${SEEK_TOLERANCE_SECONDS}){
    player.setCurrentTime(maxWatched).catch(function(){});
    send({type:'seekBlocked',currentTime:maxWatched,duration:duration,highestWatched:maxWatched});return;
  }
  if(current<=maxWatched+${SEEK_TOLERANCE_SECONDS}) maxWatched=Math.max(maxWatched,current);
  const percentage=duration>0?Math.min(100,(maxWatched/duration)*100):0;
  send({type:'progress',currentTime:current,duration:duration,highestWatched:maxWatched,percentage:percentage});
  if(!completionSent && percentage>=${COMPLETION_PERCENTAGE}){
    completed=true;completionSent=true;
    send({type:'completed',currentTime:current,duration:duration,highestWatched:maxWatched,percentage:percentage});
  }
});
player.on('seeked',function(data){if(!completed && Number(data.seconds||0)>maxWatched+${SEEK_TOLERANCE_SECONDS}){player.setCurrentTime(maxWatched).catch(function(){});}});
</script></body></html>`;
}

function EmbeddedTrackedPlayer(props: TrackedVideoPlayerProps & { html: string }) {
  function handleMessage(raw: string) {
    try {
      const payload = JSON.parse(raw) as VideoProgressSnapshot & { type: string };
      const snapshot: VideoProgressSnapshot = {
        currentTime: Number(payload.currentTime || 0),
        duration: Number(payload.duration || 0),
        highestWatched: Number(payload.highestWatched || 0),
        percentage: Number(payload.percentage || 0),
      };
      if (payload.type === 'progress') props.onProgress(snapshot);
      if (payload.type === 'completed') props.onCompleted(snapshot);
    } catch {
      // Ignore malformed messages from the embedded player.
    }
  }

  return (
    <WebView
      allowsFullscreenVideo
      javaScriptEnabled
      mediaPlaybackRequiresUserAction={false}
      onMessage={(event) => handleMessage(event.nativeEvent.data)}
      originWhitelist={['*']}
      source={{ html: props.html }}
      style={styles.video}
    />
  );
}

function DirectTrackedPlayer(props: TrackedVideoPlayerProps) {
  const highestWatchedRef = useRef(Math.max(0, props.initialHighestWatched || 0));
  const completedRef = useRef(props.alreadyCompleted);
  const completionSentRef = useRef(props.alreadyCompleted);
  const durationRef = useRef(0);

  const player = useVideoPlayer({ uri: props.uri }, (videoPlayer) => {
    videoPlayer.loop = false;
    videoPlayer.timeUpdateEventInterval = 1;
    if (props.initialHighestWatched && props.initialHighestWatched > 0) {
      videoPlayer.currentTime = props.initialHighestWatched;
    }
  });

  useEffect(() => {
    completedRef.current = props.alreadyCompleted;
    if (props.alreadyCompleted) completionSentRef.current = true;
  }, [props.alreadyCompleted]);

  useEffect(() => {
    const sourceSubscription = player.addListener('sourceLoad', ({ duration }) => {
      durationRef.current = Number(duration || 0);
    });
    const timeSubscription = player.addListener('timeUpdate', ({ currentTime }) => {
      const duration = durationRef.current || Number(player.duration || 0);
      if (!completedRef.current && currentTime > highestWatchedRef.current + SEEK_TOLERANCE_SECONDS) {
        player.currentTime = highestWatchedRef.current;
        return;
      }

      if (currentTime <= highestWatchedRef.current + SEEK_TOLERANCE_SECONDS) {
        highestWatchedRef.current = Math.max(highestWatchedRef.current, currentTime);
      }
      const percentage = duration > 0 ? Math.min(100, (highestWatchedRef.current / duration) * 100) : 0;
      const snapshot = {
        currentTime,
        duration,
        highestWatched: highestWatchedRef.current,
        percentage,
      };
      props.onProgress(snapshot);
      if (!completionSentRef.current && percentage >= COMPLETION_PERCENTAGE) {
        completedRef.current = true;
        completionSentRef.current = true;
        props.onCompleted(snapshot);
      }
    });

    return () => {
      sourceSubscription.remove();
      timeSubscription.remove();
    };
  }, [player, props.onCompleted, props.onProgress]);

  return (
    <VideoView
      allowsFullscreen
      contentFit="contain"
      nativeControls
      player={player}
      requiresLinearPlayback={!props.alreadyCompleted}
      style={styles.video}
    />
  );
}

export function TrackedVideoPlayer(props: TrackedVideoPlayerProps) {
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

  if (youtubeId) {
    return <EmbeddedTrackedPlayer {...props} html={buildYouTubeHtml(youtubeId, props.initialHighestWatched || 0, props.alreadyCompleted)} />;
  }

  if (vimeoId) {
    return <EmbeddedTrackedPlayer {...props} html={buildVimeoHtml(vimeoId, props.initialHighestWatched || 0, props.alreadyCompleted)} />;
  }

  return <DirectTrackedPlayer {...props} />;
}

const styles = StyleSheet.create({
  video: {
    backgroundColor: '#000000',
    borderRadius: radii.md,
    height: 330,
    overflow: 'hidden',
    width: '100%',
  },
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
