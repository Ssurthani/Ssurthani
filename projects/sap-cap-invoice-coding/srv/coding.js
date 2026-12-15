'use strict';

const cds = require('@sap/cds');
const { SELECT } = cds.ql;
const { recommend, validate } = require('../domain/rules');
const { explain } = require('../domain/explain');

module.exports = class CodingService extends cds.ApplicationService {
  async init() {
    const { Postings, Combinations } = this.entities;
    this.on('recommend', async req => {
      try {
        validate(req.data);
      } catch (error) {
        return req.reject(400, error.message);
      }
      const { company, supplier, category } = req.data;
      const postings = await SELECT.from(Postings).where({ company, supplier, category });
      const policy = await SELECT.from(Combinations).where({ company, category });
      return explain(recommend(req.data, postings, policy));
    });
    return super.init();
  }
};
