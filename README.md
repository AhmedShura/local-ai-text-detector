# Local AI Text Detector

Check up to 5,000 words of English text for patterns associated with AI writing. Your text stays in your browser. Scores can be wrong, especially for short texts, and cannot establish authorship.

## Run locally

```sh
npm ci
npm run dev
```

Open [localhost:5178](http://localhost:5178/). On first use, the app asks before downloading the [Fakespot AI Detector](https://huggingface.co/hbhanushali/fakespot-ai-detector-onnx) (q8, about 125 MB). Transformers.js reuses the model while it remains in the browser cache.

## How it works

The app checks the language locally with `franc-min`. A Web Worker runs the model using Transformers.js and self-hosted ONNX Runtime Web (WebAssembly), keeping the editor responsive.

```mermaid
flowchart TD
    A[First analysis in this tab] --> Cache{All model files in the browser cache?}
    Cache -->|Yes| Load[Load the model locally]
    Cache -->|No| Ask{Allow the download?}
    Ask -->|Cancel| Stop[Return to the editor]
    Ask -->|Yes| Download[Download about 125 MB and cache the files]
    Download --> Load
    Load --> B[Split the text into sentences with Intl.Segmenter]
    B --> C[Group consecutive sentences into chunks of up to 510 tokens]
    C --> D[Score each chunk locally]
    D --> E[Weight scores by token count]
    E --> F[Display overall AI score]
    F -->|Then| G[Score the original sentences individually]
    B -.->|Original sentences| G
    G --> H[Highlight each sentence as its score arrives]
```

**Why 510 tokens?** The model accepts 512 tokens and reserves two for the start and end markers. If the next sentence won’t fit, it starts a new chunk. Only sentences longer than 510 tokens are split.

**How scores differ.** A 400-token chunk contributes twice as much to the overall score as a 200-token chunk. Sentence scores drive the highlights and never change the overall score. For a single sentence, the app reuses the overall score.
