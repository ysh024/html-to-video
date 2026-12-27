const ffmpeg = require('ffmpeg-static');
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');

const args = process.argv.slice(2);
if (args.length === 0) {
  console.log('Usage: node add_audio.js <audio_file_path> [video_file_path] [output_file_path]');
  console.log('Example: node add_audio.js voiceover.mp3');
  process.exit(1);
}

const audioFile = path.resolve(args[0]);
let videoFile = args[1] ? path.resolve(args[1]) : path.resolve('DocGet_Promo_1080x1920_60fps.mp4');

if (!fs.existsSync(videoFile)) {
  const altVideo = path.resolve('DocGet_Promo_1080x1920_30fps.mp4');
  if (fs.existsSync(altVideo)) {
    videoFile = altVideo;
  }
}

const outputFile = args[2]
  ? path.resolve(args[2])
  : path.resolve(path.dirname(videoFile), path.basename(videoFile, path.extname(videoFile)) + '_with_audio.mp4');

if (!fs.existsSync(audioFile)) {
  console.error(`❌ Audio file not found: ${audioFile}`);
  process.exit(1);
}

if (!fs.existsSync(videoFile)) {
  console.error(`❌ Video file not found: ${videoFile}`);
  console.error('Please render the video first using: node render.js');
  process.exit(1);
}

console.log('====================================================');
console.log('       DocGet Audio + Video Muxer                   ');
console.log('====================================================');
console.log(`Video File : ${videoFile}`);
console.log(`Audio File : ${audioFile}`);
console.log(`Output     : ${outputFile}`);
console.log('----------------------------------------------------');

const ffmpegArgs = [
  '-y',
  '-i', videoFile,
  '-i', audioFile,
  '-c:v', 'copy',
  '-c:a', 'aac',
  '-b:a', '192k',
  '-shortest',
  '-movflags', '+faststart',
  outputFile
];

const proc = spawn(ffmpeg, ffmpegArgs, { stdio: 'inherit' });

proc.on('close', (code) => {
  if (code === 0) {
    console.log('\n====================================================');
    console.log(`✅ Success! Video with audio created: ${outputFile}`);
    console.log('====================================================\n');
  } else {
    console.error(`\n❌ FFmpeg exited with code ${code}`);
  }
});

