cask "reynr" do
  arch arm: "aarch64", intel: "x64"

  version "0.7.3"
  sha256 arm:   "12ebac0909c569d068cd7cba0ba218932dd5c01baeb51567d4a1fae226f1f6bf",
         intel: "e2ddda4980bacb39746fadb52f8d5067a7e8142b1ad781fc14ae83ed74d297f7"

  url "https://github.com/dev-aiden/reynr/releases/download/v#{version}/Reynr_#{version}_#{arch}.dmg"
  name "Reynr"
  desc "Lightweight local workspace for running AI coding CLIs side by side without an IDE"
  homepage "https://github.com/dev-aiden/reynr"

  livecheck do
    url :url
    strategy :github_latest
  end

  app "Reynr.app"

  zap trash: [
    "~/.reynr",
    "~/Library/Application Support/dev.aiden.reynr",
    "~/Library/Caches/dev.aiden.reynr",
    "~/Library/Preferences/dev.aiden.reynr.plist",
  ]
end
