'use strict';
const { Passport } = require('passport');
const LocalStrategy = require('passport-local').Strategy;
const { Strategy: JwtStrategy, ExtractJwt } = require('passport-jwt');
const bcrypt = require('bcryptjs');

function configurePassport(db, jwtSecret) {
  const passport = new Passport();
  passport.use('local', new LocalStrategy({ usernameField: 'email', passwordField: 'password' }, async (email, password, done) => {
    try {
      const user = await db.User.scope('withPassword').findOne({ where: { email: email.trim().toLowerCase() } });
      if (!user || !(await bcrypt.compare(password, user.password))) return done(null, false);
      return done(null, user);
    } catch (error) { return done(error); }
  }));
  passport.use('jwt', new JwtStrategy({
    jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(), secretOrKey: jwtSecret,
    algorithms: ['HS256'], issuer: 'hybridge-blog-api', audience: 'hybridge-blog-client'
  }, async (payload, done) => {
    try {
      if (!Number.isSafeInteger(payload.id) || payload.id < 1) return done(null, false);
      const user = await db.User.findByPk(payload.id);
      return done(null, user || false);
    } catch (error) { return done(error, false); }
  }));
  return passport;
}
module.exports = { configurePassport };
