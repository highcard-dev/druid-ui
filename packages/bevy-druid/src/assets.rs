//! Single-file reads. The host resolves package names and authorizes external GETs.
use crate::druid::openui::http;
use bevy::{
    asset::io::{
        AssetReader, AssetReaderError, AssetSourceBuilder, AssetSourceId, PathStream, Reader,
        VecReader,
    },
    prelude::*,
};
use std::path::Path;

struct DruidAssetReader(&'static str);

pub(super) fn register(app: &mut App) {
    for (source, prefix) in [
        (AssetSourceId::Default, "druid-asset:///"),
        (AssetSourceId::from("https"), "https://"),
        (AssetSourceId::from("http"), "http://"),
    ] {
        app.register_asset_source(
            source,
            AssetSourceBuilder::new(move || Box::new(DruidAssetReader(prefix))),
        );
    }
}

impl AssetReader for DruidAssetReader {
    async fn read<'a>(&'a self, path: &'a Path) -> Result<impl Reader + 'a, AssetReaderError> {
        let name = path
            .to_str()
            .ok_or_else(|| AssetReaderError::NotFound(path.into()))?;
        let response = http::request(http::RequestOptions {
            url: format!("{}{name}", self.0),
            method: "GET".into(),
            headers: vec![],
            body: None,
        })
        .await
        .map_err(std::io::Error::other)?;
        Ok(VecReader::new(response.body))
    }
    async fn read_meta<'a>(&'a self, path: &'a Path) -> Result<impl Reader + 'a, AssetReaderError> {
        // Avoid a second permission prompt for speculative .meta probes.
        Err::<VecReader, _>(AssetReaderError::NotFound(path.into()))
    }
    async fn read_directory<'a>(
        &'a self,
        path: &'a Path,
    ) -> Result<Box<PathStream>, AssetReaderError> {
        Err(AssetReaderError::NotFound(path.into()))
    }
    async fn is_directory<'a>(&'a self, _: &'a Path) -> Result<bool, AssetReaderError> {
        Ok(false)
    }
}
