FROM node:24-alpine
WORKDIR /app
COPY . .
RUN npm install --ignore-scripts && npm run build
ENV BIND_ADDRESS=0.0.0.0
EXPOSE 3000 8080
CMD ["npm","start"]
