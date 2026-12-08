module.exports = function start({ rpc }) {
  rpc.handle({
    async *greet({ name, times }) {
      for (let i = 0; i < times; i++) yield `Hello, ${name}`
    },

    async hello() {
      return `Hello, ${await rpc.whoami()}`
    }
  })
}
