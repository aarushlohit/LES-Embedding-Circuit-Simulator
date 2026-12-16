# Performance Report

Lohit Embedded Studio — Created by AarushLohit

16 December 2026 · master · a332a35059229dda91cbbb66f80614aafb8eb36f plus explicitly identified working changes

Ryzen 9 8945HS, Parrot 7.5 Linux x86_64. Tauri debug, optimized web assets, Xvfb 1600×1000, concurrent verification work. Nearest-rank p95. Short runs, no warmup exclusion. See desktop-bench.py and bench.log. Startup includes WebDriver overhead, not installation. RSS sums the application and its descendants so shared pages can be counted more than once. CPU is a one-second sample, 100% per core. One motor graph was observed over 1.5 seconds per session. Canvas clearing is only a redraw proxy.

|Measurement|N|min|median|p95|max|
|---|---:|---:|---:|---:|---:|
|WebDriver session creation through shell attribution (ms)|12|734.000 | 2141.500 | 2214.000 | 2214.000|
|idle RSS MiB|3|757.496 | 779.656 | 795.984 | 795.984|
|idle CPU %|3|2.000 | 3.000 | 7.000 | 7.000|
|active RSS MiB|3|810.199 | 816.113 | 837.574 | 837.574|
|active CPU %|3|89.900 | 100.900 | 142.800 | 142.800|
|Speed plot clearRect calls/s|3|17.322 | 20.667 | 22.000 | 22.000|
|Save via IPC (ms)|30|0.000 | 3.000 | 22.000 | 24.000|
|Load via IPC (ms)|30|1.000 | 2.000 | 15.000 | 19.000|

Node 24, 31 iterations, two-part Uno and LED fixture, 8 × 1024 synthetic points spaced by 1 ms. The release motor includes process launch and JSONL for one simulated second. Raw distributions summarized in science.log.

|Measurement (ms)|min|median|p95|max|
|---|---:|---:|---:|---:|
|import|0.0202|0.0628|0.2031|0.6732|
|AutoFix|0.0586|0.0929|0.3776|0.4232|
|8192 ingest including allocation|2.0691|2.8107|4.3618|6.9373|
|8-channel aligned view 512 buckets|0.7135|0.8243|1.7111|2.9200|
|1 s motor incl process and JSONL|7.1390|8.2816|10.7552|10.9670|

Batch ingestion median implies roughly 2.9 million samples/s in memory, excluding transport and rendering. No sustained throughput claim. §9 requires interaction p95 below 100 ms, ≥20 fps on eight 1 ksample/s channels, 60 minutes without unbounded memory growth and an eight-hour lab soak. Small save/load timings are below 100 ms here. Full interactions, simultaneous eight-channel presented FPS, dropped-frame counts, both soaks, native GPU behavior and optimized desktop release performance remain unverified.
