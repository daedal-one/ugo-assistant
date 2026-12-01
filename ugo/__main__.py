import os

import uvicorn

if __name__ == "__main__":
    uvicorn.run(
        "ugo.server:app",
        host="127.0.0.1",
        port=int(os.environ.get("UGO_PORT", "8792")),
        ws_max_size=6 * 1024 * 1024,
        log_level="info",
    )
