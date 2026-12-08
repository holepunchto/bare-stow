const Schema = require('bare-rpc-schema')

const schema = new Schema({ roles: ['host', 'bundle'] })

schema.struct('greeting', [
  { name: 'name', type: 'string' },
  { name: 'times', type: 'uint' }
])

schema.request('greet', { server: 'bundle', request: 'greeting', response: { stream: 'string' } })
schema.request('hello', { server: 'bundle', response: 'string' })
schema.request('whoami', { server: 'host', response: 'string' })

module.exports = schema
