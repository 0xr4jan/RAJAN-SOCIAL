// Fetches photos and stories away from the screen. They are large, and reading them where the
// screen is drawn makes scrolling and taps wait. The page does the same itself if this cannot start.
onmessage = async ({data: {id, url, init, time}}) => {
    try {
        const response = await fetch(url, {...init, signal: AbortSignal.timeout(time)});
        if (!response.ok) throw new Error('Server answer ' + response.status);
        postMessage({id, answer: await response.json()});
    } catch (error) { postMessage({id, error: error.message}); }
};
