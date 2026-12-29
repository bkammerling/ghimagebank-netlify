// Flickr's original-size URLs are signed (?s=...) and expire, so the url_o saved in
// MongoDB can't be used for downloads. This asks Flickr for a fresh one on demand.
const Flickr = require('flickr-sdk');

const flickr = new Flickr(Flickr.OAuth.createPlugin(
  process.env.FLICKR_API_KEY,
  process.env.FLICKR_API_SECRET,
  process.env.FLICKR_OAUTH_TOKEN,
  process.env.FLICKR_OAUTH_TOKEN_SECRET
));

const respond = (statusCode, body) => ({
  headers: {
    "Access-Control-Allow-Origin": "*",
    "Content-Type": "application/json",
    "Cache-Control": "no-store"
  },
  statusCode,
  body: JSON.stringify(body)
});

exports.handler = async event => {
  const { id } = event.queryStringParameters || {};
  if (!/^\d+$/.test(id || '')) return respond(400, { error: 'A numeric image id is required' });

  try {
    const flickrResponse = await flickr.photos.getSizes({ photo_id: id });
    const original = flickrResponse.body.sizes.size.find(size => size.label === 'Original');
    if (!original) return respond(404, { error: 'Flickr returned no original size for this image' });
    return respond(200, { url: original.source });
  } catch(e) {
    console.error('getDownloadUrl failed:', e.message);
    return respond(502, { error: 'Could not get a download URL from Flickr' });
  }
}
