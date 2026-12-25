/** Only public distribution metadata from the builder configuration is included in the app. */
declare const __SC_RELEASE__: { appId: string; publish: { provider: "github"; owner: string; repo: string } };

export const { appId, publish } = __SC_RELEASE__;
export const repositoryUrl = `https://github.com/${publish.owner}/${publish.repo}`;
export const releasesUrl = `${repositoryUrl}/releases/latest`;
