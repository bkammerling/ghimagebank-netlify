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

  const andConditions = [];

  // Filters aren't considered in scoring
  const filterConditions = [];
  // Musts are considered in scoring
  const mustConditions = [];
  
  // REQUIRED: parent brand filter
  if (parent) {
    filterConditions.push({ 
      text: { path: "brand", query: parent }
    });
    andConditions.push({ brand: parent });
  }

  // Text search
  if (search && search.trim()) {
    const searchWords = search.trim().split(/\s+/);
    searchWords.forEach(word => {
      mustConditions.push({
        wildcard: { query: `*${word}*`, path: "title", allowAnalyzedField: true }
      });
    });
  }

  // Brand code prefix
  if (brand) {
    filterConditions.push({ 
      regex: { query: `${brand}[0-9]{4}.*`, path: "title", allowAnalyzedField: true }
    });
  }
  
  // Country filter - requires spaces on either side
  if (country) {
    filterConditions.push({ 
      text: { query: `${country}`, path: "title" }
    });
  }

  // Date range
  if (dates && dates.length > 20) {
    const [start, end] = dates.split(",").map((d) => Math.floor(new Date(d).getTime() / 1000));
    filterConditions.push({
      range: { path: "dateupload", gte: start, lte: end }
    });
  }

  // LOS filter
  if (los === "true") {
    filterConditions.push({ 
      text: { query: `LOS`, path: "title" }
     });
  }

  const pipeline = [];

  // If we have filters beyond the parent brand filter, do search with compound
  if (filterConditions.length > 1 || mustConditions.length > 0) {
    pipeline.push({
      $search: {
        index: "dynamic",
        compound: {
          filter: filterConditions,
          must: mustConditions
        }
      }
    });
  } else {
    pipeline.push({ $match: { $and: andConditions } });
  }

  pipeline.push(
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
  );

  // logging filter for debugging an issue
  console.dir(pipeline, { depth: null, colors: true });

  const [res] = await client.db("image_bank").collection("images").aggregate(pipeline).toArray();
  const images = res.results;
  const count = res.count || 0;
  console.log(`Found ${count} item(s).`);
  return { count, images };
}