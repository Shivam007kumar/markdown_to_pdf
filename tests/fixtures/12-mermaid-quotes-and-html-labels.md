# Mermaid: Quotes and HTML Labels Regression

Diagrams that contain `"` in node labels, `<br/>` in labels, and `-->|LABEL|`
syntax — the exact patterns that broke `data-mermaid-src` attribute injection.

## Flowchart with Quoted Subgraph Labels

```mermaid
flowchart TB
    subgraph Inputs["1. Local Inputs (Zero Cloud Credentials Needed)"]
        MD[Markdown File]
        CSS[Custom CSS]
    end
    subgraph Render["2. Browser Render Pipeline"]
        MI[markdown-it]
        KT[KaTeX Math]
        MJ[Mermaid.js]
    end
    subgraph Output["3. Output"]
        PDF[Chrome Print → PDF]
        SL[Share Link via Redis]
    end
    MD --> MI
    CSS --> MI
    MI --> KT
    MI --> MJ
    KT --> PDF
    MJ --> PDF
    PDF --> SL
```

## Flowchart with HTML Labels and Arrow Labels

```mermaid
flowchart LR
    GH["(:GitHub Actions)<br/>build & test"]
    WF["(:Workflow)<br/>id, trigger"]
    VPS["(:Oracle VPS)<br/>1 GB RAM"]
    CF["(:Cloudflare)<br/>Tunnel"]

    GH -->|DEPLOYS_TO| VPS
    WF -->|ALLOWS_DOMAIN| CF
    CF -->|PROXIES| VPS
    GH -->|TRIGGERS| WF
```

## Sequence Diagram with Loop and Alt

```mermaid
sequenceDiagram
    autonumber
    actor User
    participant Browser
    participant Caddy
    participant RustAPI
    participant Redis

    User->>Browser: paste Markdown
    Browser->>Browser: renderDocument()
    Browser->>Browser: window.print()

    User->>Browser: click Share
    Browser->>Caddy: POST /api/share
    Caddy->>RustAPI: POST /share (strip /api)
    RustAPI->>Redis: SET share:abc123

    loop TTL check
        Redis-->>RustAPI: volatile-ttl eviction
    end

    alt Share link valid
        RustAPI-->>Caddy: 200 { id, url }
        Caddy-->>Browser: 200
        Browser-->>User: copy link
    else Expired or not found
        RustAPI-->>Browser: 404
    end
```
