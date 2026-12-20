---
'@amphion/http': patch
---

Shutting down no longer waits seconds for a keep-alive connection whose response was still being written when `close()` began (a file or a stream): it is closed as soon as the response ends.
