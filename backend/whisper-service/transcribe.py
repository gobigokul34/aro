import sys
from faster_whisper import WhisperModel


model = WhisperModel(
    "base",
    device="cpu",
    compute_type="int8"
)


audio_file = sys.argv[1]


segments, info = model.transcribe(
    audio_file
)

segments = list(segments)
duration = getattr(info, "duration", 0)
if not duration and segments:
    duration = segments[-1].end

import json
text = ""

for segment in segments:
    text += segment.text

clean_text = text.strip()
words_count = len(clean_text.split()) if clean_text else 0

result = {
    "language": info.language,
    "transcript": clean_text,
    "duration": round(float(duration or 0), 2),
    "words": words_count
}

print(json.dumps(result))