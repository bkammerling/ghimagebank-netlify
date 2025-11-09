// imagebank initialization
const {MongoClient} = require('mongodb');
const DB_USER = process.env.DB_USER,
      DB_PASS = process.env.DB_PASS;
const maximumNumberOfResults = 30;
const uri = `mongodb+srv://${DB_USER}:${DB_PASS}@gh-imagebank.axxa1.mongodb.net/image_bank?retryWrites=true&w=majority`;
let output;

exports.handler = async event => {
  const query = event.queryStringParameters;
  const client = new MongoClient(uri);
  try {
    await client.connect();
    output = await findImages(client, query);
    status = 200;
  } catch(e) {
    console.log(e);
    status = 404;
  } finally {
    await client.close();
  }
  return {
    headers: {
      "Access-Control-Allow-Origin": "*",
      "Content-Type": "application/json"
    },
    statusCode: status,
    body: JSON.stringify(output)
  }
}


async function findImages(client, query = {} ) {
  // Set up filter from query object
  const { p: page, search, brand, parent, country, dates, los, ren } = query;

  let sortClause = { dateupload: -1 };

  // Build $and array for all match conditions
  const andConditions = [];
  
  // Required: parent brand filter
  if (parent) {
    andConditions.push({ brand: parent });
  }

  // Text search
  if (search && search.trim()) {
    andConditions.push({ $text: { $search: search.trim() } });
    // When using text search, sort by text score first, then by date
    sortClause = { score: { $meta: "textScore" }, dateupload: -1 };
  }

  // Brand code prefix
  if (brand) {
    andConditions.push({ title: new RegExp(`^${brand}`, 'i') });
  }
  
  // Country filter - requires spaces on either side
  if (country) {
    andConditions.push({ title: new RegExp(`\\s${country}\\s`, 'i') });
  }

  // Date range
  if (dates && dates.length > 20) {
    const [start, end] = dates.split(",").map((d) => Math.floor(new Date(d).getTime() / 1000));
    andConditions.push({ dateupload: { $gte: start, $lte: end } });
  }

  // LOS filter
  if (los === "true") {
    andConditions.push({ title: /LOS/i });
  }

  // Ren filter
  if (ren === "true") {
    andConditions.push({ title: /^\w{1,3}Ren\d/i });
  }

  // Build final match condition
  const matchCondition = andConditions.length > 0 ? { $and: andConditions } : {};

  const pipeline = [
    { $match: matchCondition },
    // Project the text score if we're doing text search
    ...(search && search.trim() ? [{ $addFields: { score: { $meta: "textScore" } } }] : []),
    {
      $facet: {
        results: [
          { $sort: sortClause },
          { $skip: page > 0 ? ((page - 1) * maximumNumberOfResults) : 0 },
          { $limit: maximumNumberOfResults }
        ],
        totalCount: [{ $count: "count" }]
      }
    },
    {
      $project: {
        results: 1,
        count: { $arrayElemAt: ["$totalCount.count", 0] }
      }
    }
  ];

  // logging filter for debugging an issue
  console.dir(pipeline, { depth: null, colors: true });

  const [res] = await client.db("image_bank").collection("images").aggregate(pipeline).toArray();
  const images = res.results;
  const count = res.count || 0;
  console.log(`Found ${count} item(s).`);
  return { count, images };
}