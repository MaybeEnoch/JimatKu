import express from "express";

const app = express();
app.use(express.json());

const PORT = Number(process.env.PORT ?? 4000);

app.get("/api/health", (_req, res) => {
  res.json({ status: "ok" });
});

app.listen(PORT, () => {
  console.log(`JimatKu server listening on http://localhost:${PORT}`);
});
